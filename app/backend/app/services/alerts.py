"""Alerts: each person picks a channel (Slack, email, Microsoft Teams) and the events they want.

Delivery reads the hash-chained activity log, so an alert can only describe something that was
recorded. The worker calls ``dispatch`` every few seconds; each (subscription, event) is sent at
most once (``alert_deliveries`` is unique on it) and every attempt is kept, success or failure,
so people can see what went out. Only events after the subscription was created are sent.
"""

import logging
import smtplib
from datetime import timedelta
from email.message import EmailMessage
from html import escape

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import as_utc, utcnow
from app.core.config import Settings
from app.core.errors import AppError, Forbidden, NotFound
from app.database.models import (
    AlertDelivery,
    AlertSubscription,
    AuditEvent,
    Incident,
    IncidentResource,
    Resource,
    TeamRequest,
    User,
    Workspace,
)
from app.integrations.slack import SlackFactory
from app.security import rbac, secrets_box
from app.services import audit, blast_radius, slack_approvals
from app.services.audit import Actor

log = logging.getLogger("flagmesh.alerts")

# event id -> (plain words, audit actions that raise it)
EVENTS: dict[str, tuple[str, tuple[str, ...]]] = {
    "incident_opened": ("An incident opens", ("incident.opened", "incident.declared")),
    "approval_needed": ("A backup needs approval", ("mitigation.proposed", "recovery.proposed")),
    "backup_applied": ("A backup is applied", ("mitigation.succeeded",)),
    "backup_failed": ("A backup fails", ("mitigation.failed", "recovery.failed")),
    "incident_resolved": ("An incident is resolved", ("incident.transitioned",)),
    "request_answered": ("My request is answered", ("request.done", "request.declined")),
}
CHANNELS = ("slack", "email", "teams")
SEVERITY_RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}
MIN_SEVERITY = ("critical", "high", "medium", "all")
BATCH = 25


def capabilities(session: Session, s: Settings, ws_id: str, user: User,
                 role: str | None = None) -> dict:
    slack = slack_approvals._config(session, ws_id)
    return {
        "email": bool(s.smtp_host), "email_note": None if s.smtp_host else
        "Email is off: the server has no FLAGMESH_SMTP_HOST.",
        "local_inbox": (s.smtp_host or "") == "mailpit",
        "slack": bool(slack and slack.enabled), "slack_team": slack.team_name if slack else None,
        "teams": True, "my_email": user.email,
        "events": [{"id": k, "label": v[0]} for k, v in EVENTS.items()
                   if role is None or rbac.alert_event_allowed(role, k)],
        "shared_channels": role is None or rbac.has_permission(
            role, rbac.Permission.ALERT_CHANNEL),
    }


def _out(sub: AlertSubscription) -> dict:
    return {"id": sub.id, "channel": sub.channel, "target": sub.target_hint,
            "events": sub.events, "min_severity": sub.min_severity, "enabled": sub.enabled,
            "last_sent_at": sub.last_sent_at.isoformat() if sub.last_sent_at else None,
            "last_error": sub.last_error, "created_at": sub.created_at.isoformat()}


def _mine(session: Session, ws_id: str, user_id: str, sub_id: str) -> AlertSubscription:
    sub = session.get(AlertSubscription, sub_id)
    if sub is None or sub.workspace_id != ws_id or sub.user_id != user_id:
        raise NotFound("That alert is not yours")
    return sub


def listing(session: Session, ws_id: str, user_id: str) -> list[dict]:
    rows = session.scalars(select(AlertSubscription).where(
        AlertSubscription.workspace_id == ws_id, AlertSubscription.user_id == user_id)
        .order_by(AlertSubscription.created_at)).all()
    return [_out(r) for r in rows]


def deliveries(session: Session, ws_id: str, user_id: str, limit: int = 20) -> list[dict]:
    rows = session.execute(
        select(AlertDelivery, AlertSubscription.channel, AlertSubscription.target_hint)
        .join(AlertSubscription, AlertSubscription.id == AlertDelivery.subscription_id)
        .where(AlertSubscription.workspace_id == ws_id, AlertSubscription.user_id == user_id)
        .order_by(AlertDelivery.at.desc()).limit(limit)).all()
    return [{"id": d.id, "event": d.event, "at": d.at.isoformat(), "ok": d.ok,
             "summary": d.summary, "error": d.error, "channel": ch, "target": hint}
            for d, ch, hint in rows]


def create(session: Session, s: Settings, ws_id: str, user: User, *, channel: str,
           target: str | None, events: list[str], min_severity: str,
           role: str | None = None) -> dict:
    if channel not in CHANNELS:
        raise AppError("Pick Slack, email or Microsoft Teams.")
    events = [e for e in dict.fromkeys(events)
              if e in EVENTS and (role is None or rbac.alert_event_allowed(role, e))]
    shared = channel == "teams" or (channel == "slack" and (target or "me").strip() != "me")
    if shared and role is not None and not rbac.has_permission(role, rbac.Permission.ALERT_CHANNEL):
        raise Forbidden("Your role can't send alerts to a shared channel. Use email or a Slack DM.")
    if not events:
        raise AppError("Pick at least one event.")
    if min_severity not in MIN_SEVERITY:
        raise AppError("Severity is critical, high, medium or all.")
    target = (target or "").strip()
    if channel == "email":
        if not s.smtp_host:
            raise AppError("Email is not set up on this server (FLAGMESH_SMTP_HOST).")
        target = target or user.email
        if "@" not in target or len(target) > 200:
            raise AppError("Enter an email address.")
        stored, hint = target, target
    elif channel == "slack":
        cfg = slack_approvals._config(session, ws_id)
        if cfg is None or not cfg.enabled:
            raise AppError("Connect Slack first (Integrations, Slack approvals).")
        target = target or "me"
        if target != "me" and not target.upper().startswith(("C", "G")):
            raise AppError("Use 'me' for a direct message, or a channel ID like C0123456789.")
        stored = target if target == "me" else target.upper()
        hint = f"Direct message to {user.email}" if target == "me" else f"Channel {stored}"
    else:
        if not target.startswith("https://") or len(target) > 2000:
            raise AppError("Paste the Teams Workflows webhook URL (starts with https://).")
        stored = secrets_box.encrypt(s, target)
        hint = f"Teams webhook …{target[-6:]}"
    sub = AlertSubscription(workspace_id=ws_id, user_id=user.id, channel=channel, target=stored,
                            target_hint=hint, events=events, min_severity=min_severity,
                            enabled=True)
    session.add(sub)
    session.flush()
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user.id),
                 action="alerts.subscribed", target_type="alert_subscription", target_id=sub.id,
                 details={"channel": channel, "target": hint, "events": events,
                          "min_severity": min_severity})
    session.commit()
    return _out(sub)


def update(session: Session, ws_id: str, user_id: str, sub_id: str, *, enabled: bool | None,
           events: list[str] | None, min_severity: str | None) -> dict:
    sub = _mine(session, ws_id, user_id, sub_id)
    if events is not None:
        events = [e for e in dict.fromkeys(events) if e in EVENTS]
        if not events:
            raise AppError("Pick at least one event.")
        sub.events = events
    if min_severity is not None:
        if min_severity not in MIN_SEVERITY:
            raise AppError("Severity is critical, high, medium or all.")
        sub.min_severity = min_severity
    if enabled is not None:
        sub.enabled = enabled
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                 action="alerts.changed", target_type="alert_subscription", target_id=sub.id,
                 details={"enabled": sub.enabled, "events": sub.events,
                          "min_severity": sub.min_severity})
    session.commit()
    return _out(sub)


def remove(session: Session, ws_id: str, user_id: str, sub_id: str) -> None:
    sub = _mine(session, ws_id, user_id, sub_id)
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                 action="alerts.removed", target_type="alert_subscription", target_id=sub.id,
                 details={"channel": sub.channel, "target": sub.target_hint})
    session.delete(sub)
    session.commit()


# ---------------------------------------------------------------- messages


class Message:
    def __init__(self, subject: str, lines: list[str], link: str, tone: str = "info"):
        self.subject, self.lines, self.link, self.tone = subject, lines, link, tone

    @property
    def text(self) -> str:
        return "\n".join([self.subject, "", *self.lines, "", f"Open in FlagMesh: {self.link}"])


def _incident_lines(session: Session, inc: Incident) -> list[str]:
    keys = list(session.scalars(select(Resource.key).join(
        IncidentResource, IncidentResource.resource_id == Resource.id)
        .where(IncidentResource.incident_id == inc.id)))
    lines = [f"Severity: {inc.severity}", f"State: {inc.state.replace('_', ' ')}"]
    if keys:
        br = blast_radius.compute(session, inc.workspace_id, keys)
        names = [f.name for f in br.features][:5]
        lines.append(f"Services: {', '.join(keys[:4])}")
        lines.append(f"Features affected: {len(br.features)}"
                     + (f" ({', '.join(names)})" if names else ""))
        unprotected = sum(1 for f in br.features if not f.fallbacks)
        if unprotected:
            lines.append(f"Features without a backup: {unprotected}")
    return lines


def build(session: Session, s: Settings, ws: Workspace, ev: AuditEvent, event: str) -> Message:
    base = s.public_url.rstrip("/")
    inc = session.get(Incident, ev.incident_id) if ev.incident_id else None
    link = f"{base}/w/{ws.slug}/incidents/{inc.id}" if inc else f"{base}/w/{ws.slug}/overview"
    name = inc.title if inc else ""
    if event == "incident_opened" and inc:
        return Message(f"[{inc.severity.upper()}] Incident opened: {name}",
                       _incident_lines(session, inc), link, "bad")
    if event == "approval_needed":
        reason = (ev.details or {}).get("reason") or "A plan is waiting for a second person."
        return Message(f"Backup needs approval: {name or reason}",
                       [f"Why: {reason}", "Nobody approves their own change."], link, "warn")
    if event == "backup_applied":
        return Message(f"Backup applied and verified: {name}",
                       ["Users are on the backup. Flags were read back from Flagsmith."]
                       + (_incident_lines(session, inc) if inc else []), link, "good")
    if event == "backup_failed":
        return Message(f"Backup failed: {name}",
                       [str((ev.details or {}).get("reason") or "See the incident for details.")],
                       link, "bad")
    if event == "incident_resolved" and inc:
        end, start = as_utc(inc.resolved_at or utcnow()), as_utc(inc.detected_at)
        mins = max(0, int((end - start).total_seconds() // 60))
        return Message(f"Resolved: {name}", [f"Open for {mins // 60} h {mins % 60} min",
                                              f"Severity: {inc.severity}"], link, "good")
    if event == "request_answered":
        req = session.get(TeamRequest, ev.target_id) if ev.target_id else None
        verdict = "done" if ev.action.endswith("done") else "declined"
        note = (ev.details or {}).get("comment")
        return Message(f"Your request was {verdict}: {req.title if req else ''}",
                       [f"Note: {note}"] if note else [], f"{base}/w/{ws.slug}/requests")
    return Message(f"FlagMesh: {ev.action}", [], link)


def _html(m: Message) -> str:
    color = {"bad": "#c0392b", "warn": "#b7791f", "good": "#1e8449"}.get(m.tone, "#5b3fd6")
    rows = "".join(f"<p style='margin:4px 0;color:#333'>{escape(x)}</p>" for x in m.lines)
    return (
        "<div style='font-family:Inter,Segoe UI,Arial,sans-serif;max-width:560px;margin:auto'>"
        "<div style='padding:14px 18px;background:#141320;color:#fff;border-radius:10px 10px 0 0'>"
        "<b>FlagMesh</b></div><div style='border:1px solid #e5e5ea;border-top:0;padding:18px;"
        f"border-radius:0 0 10px 10px'><div style='border-left:4px solid {color};padding-left:"
        f"10px'><h2 style='font-size:17px;margin:0 0 8px'>{escape(m.subject)}</h2>{rows}</div>"
        f"<p style='margin-top:16px'><a href='{escape(m.link)}' style='background:#5b3fd6;"
        "color:#fff;padding:8px 14px;border-radius:8px;text-decoration:none'>Open in FlagMesh"
        "</a></p><p style='color:#888;font-size:12px'>You get this because you subscribed in "
        "FlagMesh. Change it under Alerts.</p></div></div>")


# ---------------------------------------------------------------- senders (tests patch these)


def send_email(s: Settings, to: str, m: Message) -> None:
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = m.subject, s.smtp_from, to
    msg.set_content(m.text)
    msg.add_alternative(_html(m), subtype="html")
    with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=10) as smtp:
        if s.smtp_starttls:
            smtp.starttls()
        if s.smtp_user and s.smtp_password:
            smtp.login(s.smtp_user, s.smtp_password.get_secret_value())
        smtp.send_message(msg)


def post_json(url: str, payload: dict) -> None:
    r = httpx.post(url, json=payload, timeout=10)
    if r.status_code >= 300:
        raise RuntimeError(f"Webhook answered {r.status_code}")


def _teams_card(m: Message) -> dict:
    body = [{"type": "TextBlock", "text": m.subject, "weight": "Bolder", "size": "Medium",
             "wrap": True}] + [{"type": "TextBlock", "text": x, "wrap": True} for x in m.lines]
    return {"type": "message", "attachments": [{
        "contentType": "application/vnd.microsoft.card.adaptive",
        "content": {"$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
                    "type": "AdaptiveCard", "version": "1.4", "body": body,
                    "actions": [{"type": "Action.OpenUrl", "title": "Open in FlagMesh",
                                 "url": m.link}]}}]}


def deliver(session: Session, s: Settings, sub: AlertSubscription, m: Message,
            slack_factory: SlackFactory) -> None:
    if sub.channel == "email":
        send_email(s, sub.target, m)
    elif sub.channel == "teams":
        post_json(secrets_box.decrypt(s, sub.target), _teams_card(m))
    else:
        cfg, client = slack_approvals._client(session, s, sub.workspace_id, slack_factory)
        if client is None:
            raise RuntimeError("Slack is not connected")
        channel = sub.target
        if channel == "me":
            user = session.get(User, sub.user_id)
            channel = client.user_by_email(user.email)
        blocks = [{"type": "section", "text": {"type": "mrkdwn", "text": f"*{m.subject}*\n"
                   + "\n".join(m.lines) + f"\n<{m.link}|Open in FlagMesh>"}}]
        client.post_message(channel, m.subject, blocks)


def send_test(session: Session, s: Settings, ws_id: str, user_id: str, sub_id: str,
              slack_factory: SlackFactory) -> dict:
    sub = _mine(session, ws_id, user_id, sub_id)
    ws = session.get(Workspace, ws_id)
    m = Message("Test alert from FlagMesh", ["This is how alerts will reach you.",
                f"Events: {', '.join(EVENTS[e][0] for e in sub.events)}"],
                f"{s.public_url.rstrip('/')}/w/{ws.slug}/overview")
    try:
        deliver(session, s, sub, m, slack_factory)
        sub.last_error = None
        ok, err = True, None
    except Exception as exc:  # noqa: BLE001 - shown to the person who pressed the button
        ok, err = False, str(exc)[:300]
        sub.last_error = err
    session.commit()
    return {"ok": ok, "error": err}


# ---------------------------------------------------------------- dispatch


def _matches(session: Session, sub: AlertSubscription, ev: AuditEvent) -> str | None:
    for event in sub.events:
        if ev.action not in EVENTS.get(event, ("", ()))[1]:
            continue
        if event == "incident_resolved" and (ev.details or {}).get("to") != "resolved":
            continue
        if event == "request_answered":
            req = session.get(TeamRequest, ev.target_id) if ev.target_id else None
            if req is None or req.created_by != sub.user_id:
                continue
            return event
        if sub.min_severity != "all" and ev.incident_id:
            inc = session.get(Incident, ev.incident_id)
            if inc and SEVERITY_RANK.get(inc.severity, 0) < SEVERITY_RANK[sub.min_severity]:
                continue
        return event
    return None


def dispatch(session: Session, s: Settings, slack_factory: SlackFactory) -> int:
    """Send what is pending for every enabled subscription. Returns how many were attempted."""
    actions = sorted({a for _, acts in EVENTS.values() for a in acts})
    sent = 0
    for sub in session.scalars(select(AlertSubscription).where(
            AlertSubscription.enabled.is_(True))).all():
        last = sub.cursor_seq or 0
        since = sub.created_at - timedelta(seconds=1)
        events = session.scalars(select(AuditEvent).where(
            AuditEvent.workspace_id == sub.workspace_id, AuditEvent.seq > last,
            AuditEvent.at >= since, AuditEvent.action.in_(actions))
            .order_by(AuditEvent.seq).limit(BATCH)).all()
        ws = session.get(Workspace, sub.workspace_id)
        for ev in events:
            sub.cursor_seq = ev.seq
            event = _matches(session, sub, ev)
            if event is None:
                continue
            m = build(session, s, ws, ev, event)
            try:
                deliver(session, s, sub, m, slack_factory)
                ok, err = True, None
                sub.last_sent_at, sub.last_error = utcnow(), None
            except Exception as exc:  # noqa: BLE001 - one bad channel never stops the rest
                ok, err = False, str(exc)[:300]
                sub.last_error = err
                log.warning("alert delivery failed: %s", type(exc).__name__)
            session.add(AlertDelivery(subscription_id=sub.id, audit_seq=ev.seq, event=event,
                                      at=utcnow(), ok=ok, summary=m.subject[:300], error=err))
            sent += 1
        session.commit()
    return sent
