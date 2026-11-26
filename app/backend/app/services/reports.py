"""One-click reports from templates. A report is a frozen snapshot of measured data, so a shared
link shows exactly what was generated, and later changes never rewrite it.

Sections are generic (kpis, text, table, timeline, bars, weekly) so the UI and the public page
render every template the same way. Nothing is invented: a section with no data says so, and
money appears only when an admin has set the hour cost.
"""

import secrets
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import as_utc, utcnow
from app.core.config import Settings
from app.core.errors import AppError, Forbidden, NotFound
from app.database.models import (
    ActionItem,
    ActionRequest,
    AuditEvent,
    Incident,
    IncidentResource,
    Report,
    Resource,
    User,
    Workspace,
)
from app.integrations.slack import SlackFactory
from app.security import rbac
from app.services import alerts, audit, blast_radius, business
from app.services.audit import Actor

TEMPLATES = {
    "exec_brief": ("Executive incident brief", "incident",
                   "One page for leadership: impact, cost, what was done, what's next."),
    "post_incident": ("Post-incident review", "incident",
                      "Full timeline, approvals, flag changes and response times."),
    "monthly": ("Reliability report", "window",
                "Availability, cost, response speed, readiness and the costliest incidents."),
    "vendor_risk": ("Vendor risk review", "window",
                    "Which vendors many features lean on, and which have no backup."),
}
SHARE_DAYS = (1, 7, 30, 90)
TIMELINE_WORDS = {
    "incident.opened": "Incident opened automatically", "incident.declared": "Incident declared",
    "incident.transitioned": "State changed", "mitigation.proposed": "Backup proposed",
    "mitigation.approved": "Backup approved", "mitigation.rejected": "Backup rejected",
    "mitigation.succeeded": "Backup applied and verified", "mitigation.failed": "Backup failed",
    "recovery.proposed": "Recovery proposed", "recovery.approved": "Recovery approved",
    "recovery.succeeded": "Flags restored", "recovery.failed": "Recovery failed",
    "flagsmith.feature_state_changed": "Flag changed in Flagsmith",
    "flagsmith.feature_health_posted": "Feature Health posted to Flagsmith",
    "request.created": "Question or request raised", "signal.firing": "Alert received",
    "signal.resolved": "Alert cleared",
}


def templates(role: str | None = None) -> list[dict]:
    allowed = rbac.report_templates_for(role) if role else set(TEMPLATES)
    return [{"id": k, "name": v[0], "needs": v[1], "about": v[2]}
            for k, v in TEMPLATES.items() if k in allowed]


def _dur(m: float | None) -> str:
    if m is None:
        return "No data"
    if m < 1:
        return "under 1 min"
    if m < 60:
        return f"{round(m)} min"
    if m < 1440:
        return f"{m / 60:.1f} h"
    return f"{m / 1440:.1f} days"


def _money(v: float | None) -> str | None:
    if v is None:
        return None
    return f"${v / 1e6:.1f}M" if v >= 1e6 else f"${round(v / 1e3)}K" if v >= 1e3 else f"${v:.0f}"


def _mins(a, b) -> float | None:
    a, b = as_utc(a), as_utc(b)
    return max(0.0, (b - a).total_seconds() / 60) if a and b else None


def _name(session: Session, uid: str | None) -> str:
    u = session.get(User, uid) if uid else None
    return u.display_name if u else "FlagMesh"


def _incident_sections(session: Session, ws: Workspace, inc: Incident, full: bool,
                       notes: str | None) -> list[dict]:
    keys = list(session.scalars(select(Resource.key).join(
        IncidentResource, IncidentResource.resource_id == Resource.id)
        .where(IncidentResource.incident_id == inc.id)))
    br = blast_radius.compute(session, ws.id, keys) if keys else None
    feats = br.features if br else []
    events = session.scalars(select(AuditEvent).where(
        AuditEvent.workspace_id == ws.id, AuditEvent.incident_id == inc.id)
        .order_by(AuditEvent.seq)).all()
    first = {}
    for e in events:
        first.setdefault(e.action, e.at)
    backup_at = first.get("mitigation.succeeded")
    end = inc.resolved_at or utcnow()
    affected = _mins(inc.detected_at, backup_at or end)
    protected = _mins(backup_at, end) if backup_at else 0.0
    cost = round(affected / 60 * ws.hour_cost) if ws.hour_cost and affected else None
    status = "Resolved" if inc.resolved_at else "Still open"
    kpis = [
        {"label": "Status", "value": status, "note": inc.state.replace("_", " ")},
        {"label": "Users affected for", "value": _dur(affected),
         "note": "Detection to the backup, or to resolution"},
        {"label": "On a backup for", "value": _dur(protected) if backup_at else "No backup used",
         "note": "Users kept working on the backup"},
        {"label": "Estimated cost", "value": _money(cost) or "Hour cost not set",
         "note": f"{_money(ws.hour_cost)}/hour set by an admin" if ws.hour_cost else
         "An admin sets what one hour of outage costs"},
    ]
    unprotected = [f for f in feats if not f.fallbacks]
    summary = (f"{inc.title}. Severity {inc.severity}, detected "
               f"{as_utc(inc.detected_at):%d %b %Y %H:%M} UTC from {inc.source.replace('_', ' ')}."
               f" {len(feats)} feature{'s' if len(feats) != 1 else ''} depended on the failing "
               f"service{'s' if len(keys) != 1 else ''}"
               + (f" ({', '.join(keys)})" if keys else "") + "."
               + (" A backup was applied through Flagsmith and verified." if backup_at else
                  " No backup was applied."))
    out: list[dict] = [{"type": "kpis", "items": kpis},
                       {"type": "text", "title": "What happened", "body": summary}]
    if notes:
        out.append({"type": "text", "title": "Notes from the team", "body": notes})
    out.append({"type": "table", "title": "Features affected",
                "columns": ["Feature", "Criticality", "Backup"],
                "rows": [[f.name, f.criticality, f.fallbacks[0].name if f.fallbacks else
                          "No backup"] for f in feats],
                "empty": "No features were declared on these services."})
    speeds = [
        ["Detected", _dur(_mins(inc.started_at, inc.detected_at))],
        ["Backup proposed", _dur(_mins(inc.detected_at, first.get("mitigation.proposed")))
         if "mitigation.proposed" in first else "Not proposed"],
        ["Approved by a second person",
         _dur(_mins(inc.detected_at, first.get("mitigation.approved")))
         if "mitigation.approved" in first else "Not approved"],
        ["On a backup", _dur(_mins(inc.detected_at, backup_at)) if backup_at else "No backup"],
        ["Resolved", _dur(_mins(inc.detected_at, inc.resolved_at)) if inc.resolved_at
         else "Still open"],
    ]
    out.append({"type": "table", "title": "Response, measured from detection",
                "columns": ["Step", "Time"], "rows": speeds})
    nxt = []
    if unprotected:
        nxt.append(f"Add a backup for {len(unprotected)} feature"
                   f"{'s' if len(unprotected) != 1 else ''} with none: "
                   + ", ".join(f.name for f in unprotected[:5]) + ".")
    if not backup_at and feats:
        nxt.append("Rehearse the backups for these features so the next switch is minutes.")
    if not inc.resolved_at:
        nxt.append("The incident is still open; a follow-up report will show the full impact.")
    out.append({"type": "text", "title": "What's next",
                "body": " ".join(nxt) or "Nothing outstanding from this incident."})
    if full:
        reqs = session.scalars(select(ActionRequest).where(
            ActionRequest.incident_id == inc.id, ActionRequest.dry_run.is_(False))
            .order_by(ActionRequest.created_at)).all()
        rows = []
        for r in reqs:
            for i in session.scalars(select(ActionItem).where(ActionItem.request_id == r.id)):
                rows.append([r.kind, i.flagsmith_feature_name, i.environment_key,
                             _state(i.prior_state), _state(i.target_state), r.status])
        out.append({"type": "table", "title": "Flag changes through Flagsmith",
                    "columns": ["Plan", "Flag", "Environment", "Before", "After", "Status"],
                    "rows": rows, "empty": "No flag changes were made."})
        out.append({"type": "timeline", "title": "Timeline from the activity log",
                    "items": [{"at": as_utc(e.at).isoformat(),
                               "text": _event_text(e), "who": _name(session, e.actor_id)
                               if e.actor_type == "user" else e.actor_type}
                              for e in events if e.action in TIMELINE_WORDS][:80]})
    return out


def _state(st: dict | None) -> str:
    if not st:
        return "unknown"
    return ("on" if st.get("enabled") else "off") + (
        f" ({st['value']})" if st.get("value") not in (None, "") else "")


def _event_text(e: AuditEvent) -> str:
    base = TIMELINE_WORDS.get(e.action, e.action)
    d = e.details or {}
    if e.action == "incident.transitioned":
        return f"{base}: {d.get('from')} to {d.get('to')}"
    if e.action == "flagsmith.feature_state_changed" and d.get("feature"):
        return f"{base}: {d.get('feature')}"
    if e.action == "request.created" and d.get("title"):
        return f"{base}: {d['title']}"
    return base


def _window_sections(session: Session, ws: Workspace, template: str, days: int,
                     notes: str | None) -> list[dict]:
    b = business.report(session, ws.id, days)
    t, p, r, rd = b["totals"], b["previous"], b["response"], b["readiness"]
    out: list[dict] = []
    if template == "monthly":
        avail = f"{t['availability'] * 100:.2f}%" if t["availability"] is not None else "No data"
        out.append({"type": "kpis", "items": [
            {"label": "Availability", "value": avail,
             "note": "Share of the period with no incident affecting users"},
            {"label": "Incidents", "value": str(t["incidents"]),
             "note": f"{p['incidents']} in the period before"},
            {"label": "Users affected", "value": _money(t["cost_affected"])
             or _dur(t["minutes_affected"]), "note": "Estimated cost" if t["cost_affected"]
             else "Total time; money once an hour cost is set"},
            {"label": "Time to a backup", "value": _dur(r["backup"]),
             "note": "Median, detection to verified backup"},
        ]})
        if notes:
            out.append({"type": "text", "title": "Summary", "body": notes})
        out.append({"type": "weekly", "title": "User impact, week by week", "weeks": b["weekly"]})
        out.append({"type": "table", "title": "How fast the team responds (medians)",
                    "columns": ["Step", "Time"], "rows": [
                        ["Detected", _dur(r["detect"])], ["Approved", _dur(r["approve"])],
                        ["On a backup", _dur(r["backup"])], ["Resolved", _dur(r["resolve"])]]})
        out.append({"type": "bars", "title": "Recovery readiness by criticality", "items": [
            {"label": c["criticality"].title(), "value": c["with_backup"],
             "max": c["features"], "note": f"{c['with_backup']} of {c['features']} have a backup"}
            for c in rd["by_criticality"] if c["features"]]})
        out.append({"type": "table", "title": "Costliest incidents",
                    "columns": ["Incident", "Severity", "Affected", "Backup"],
                    "rows": [[i["title"], i["severity"], _money(i["cost_affected"])
                              or _dur(i["minutes_affected"]),
                              "Applied" if i["backed_up"] else "None"]
                             for i in b["top_incidents"]],
                    "empty": "No incidents in this period."})
    else:
        conc = b["concentration"]
        exposed = sum(c["unprotected"] for c in conc)
        out.append({"type": "kpis", "items": [
            {"label": "Vendors in use", "value": str(len(conc)),
             "note": "With at least one feature depending on them"},
            {"label": "Features exposed", "value": str(exposed),
             "note": "Depend on a vendor and have no backup"},
            {"label": "Readiness", "value": f"{rd['with_backup']}/{rd['features']}",
             "note": "Features that can fail over"},
            {"label": "Backups tested", "value": f"{rd['backups_tested']}/{rd['backups']}",
             "note": f"In the last {rd['tested_days']} days"},
        ]})
        if notes:
            out.append({"type": "text", "title": "Summary", "body": notes})
        out.append({"type": "bars", "title": "Features depending on each vendor", "items": [
            {"label": c["name"], "value": c["features"] - c["unprotected"], "max": c["features"],
             "note": f"{c['features']} features, {c['unprotected']} without a backup"
             + (f", {c['critical']} critical" if c["critical"] else "")} for c in conc]})
        worst = [c for c in conc if c["unprotected"]]
        out.append({"type": "text", "title": "Recommendation", "body": (
            "Add backups first where a vendor carries critical features with none: "
            + ", ".join(f"{c['name']} ({c['unprotected']})" for c in worst[:4]) + "."
            if worst else "Every feature that depends on a vendor has a backup.")})
    return out


def generate(session: Session, ws_id: str, user_id: str, *, template: str,
             incident_id: str | None, days: int, notes: str | None,
             role: str | None = None) -> dict:
    if template not in TEMPLATES:
        raise AppError("Pick a report template.")
    if role is not None and template not in rbac.report_templates_for(role):
        raise Forbidden(f"Your role can't generate a {TEMPLATES[template][0].lower()}.")
    ws = session.get(Workspace, ws_id)
    name, needs, _ = TEMPLATES[template]
    notes = (notes or "").strip() or None
    params: dict = {}
    if needs == "incident":
        inc = session.get(Incident, incident_id) if incident_id else None
        if inc is None or inc.workspace_id != ws_id:
            raise NotFound("Pick an incident in this workspace")
        sections = _incident_sections(session, ws, inc, template == "post_incident", notes)
        title = f"{name}: {inc.title}"[:200]
        params = {"incident_id": inc.id}
        period = f"Incident detected {as_utc(inc.detected_at):%d %b %Y}"
    else:
        days = max(7, min(int(days or 30), 365))
        sections = _window_sections(session, ws, template, days, notes)
        title = f"{name}, last {days} days"
        params = {"days": days}
        period = f"{(utcnow() - timedelta(days=days)):%d %b %Y} to {utcnow():%d %b %Y}"
    rep = Report(workspace_id=ws_id, template=template, title=title, params=params,
                 created_by=user_id, snapshot={
                     "template": template, "template_name": name, "title": title,
                     "workspace": ws.name, "period": period,
                     "generated_at": utcnow().isoformat(),
                     "generated_by": _name(session, user_id), "sections": sections,
                     "footnote": "Generated by FlagMesh from this workspace's incidents, "
                     "approvals and the hash-chained activity log. Money is an estimate: "
                     "measured minutes times the hour cost an admin set."})
    session.add(rep)
    session.flush()
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                 action="report.generated", target_type="report", target_id=rep.id,
                 incident_id=params.get("incident_id"),
                 details={"template": template, "title": title})
    session.commit()
    return out(rep)


def out(r: Report, full: bool = False) -> dict:
    live = bool(r.share_token and r.share_expires_at and as_utc(r.share_expires_at) > utcnow())
    d = {"id": r.id, "template": r.template, "title": r.title, "params": r.params,
         "created_by": r.created_by, "created_at": r.created_at.isoformat(),
         "shared": live, "share_token": r.share_token if live else None,
         "share_expires_at": r.share_expires_at.isoformat() if live else None, "views": r.views}
    if full:
        d["snapshot"] = r.snapshot
    return d


def listing(session: Session, ws_id: str) -> list[dict]:
    return [out(r) for r in session.scalars(select(Report).where(
        Report.workspace_id == ws_id).order_by(Report.created_at.desc()).limit(100))]


def get(session: Session, ws_id: str, report_id: str) -> Report:
    r = session.get(Report, report_id)
    if r is None or r.workspace_id != ws_id:
        raise NotFound("That report is not in this workspace")
    return r


def share(session: Session, ws_id: str, user_id: str, report_id: str, days: int) -> dict:
    if days not in SHARE_DAYS:
        raise AppError("A link lasts 1, 7, 30 or 90 days.")
    r = get(session, ws_id, report_id)
    r.share_token = secrets.token_urlsafe(24)
    r.share_expires_at = utcnow() + timedelta(days=days)
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                 action="report.shared", target_type="report", target_id=r.id,
                 details={"days": days, "title": r.title})
    session.commit()
    return out(r)


def unshare(session: Session, ws_id: str, user_id: str, report_id: str) -> dict:
    r = get(session, ws_id, report_id)
    r.share_token, r.share_expires_at = None, None
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                 action="report.unshared", target_type="report", target_id=r.id,
                 details={"title": r.title})
    session.commit()
    return out(r)


def public(session: Session, token: str) -> dict:
    r = session.scalar(select(Report).where(Report.share_token == token))
    if r is None or not r.share_expires_at or as_utc(r.share_expires_at) <= utcnow():
        raise NotFound("This report link has expired or was turned off")
    r.views = (r.views or 0) + 1
    session.commit()
    return {**r.snapshot, "expires_at": r.share_expires_at.isoformat()}


def send(session: Session, s: Settings, ws_id: str, user_id: str, report_id: str, *,
         channel: str, to: list[str], slack_factory: SlackFactory) -> dict:
    r = get(session, ws_id, report_id)
    if not r.share_token or as_utc(r.share_expires_at) <= utcnow():
        share(session, ws_id, user_id, report_id, 7)
    link = f"{s.public_url.rstrip('/')}/r/{r.share_token}"
    snap = r.snapshot
    first = next((x for x in snap.get("sections", []) if x["type"] == "kpis"), None)
    lines = [f"{k['label']}: {k['value']}" for k in (first or {}).get("items", [])]
    m = alerts.Message(f"FlagMesh report: {r.title}", [snap.get("period", ""), *lines], link)
    sent = []
    if channel == "email":
        if not s.smtp_host:
            raise AppError("Email is not set up on this server (FLAGMESH_SMTP_HOST).")
        to = [t.strip() for t in to if "@" in t][:20]
        if not to:
            raise AppError("Add at least one email address.")
        for t in to:
            alerts.send_email(s, t, m)
            sent.append(t)
    elif channel == "slack":
        sub = alerts.AlertSubscription(workspace_id=ws_id, user_id=user_id, channel="slack",
                                       target=(to[0] if to else "me") or "me")
        alerts.deliver(session, s, sub, m, slack_factory)
        sent.append(sub.target)
    else:
        raise AppError("Send by email or Slack.")
    audit.record(session, workspace_id=ws_id, actor=Actor("user", user_id),
                 action="report.sent", target_type="report", target_id=r.id,
                 details={"channel": channel, "to": sent, "title": r.title})
    session.commit()
    return {**out(r), "sent_to": sent, "link": link}
