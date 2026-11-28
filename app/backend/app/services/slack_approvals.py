"""Approve or reject FlagMesh change requests from Slack.

Slack is only another place to click the button. Every rule still runs in FlagMesh: the Slack
user is matched to a FlagMesh member by verified email, that member needs the approve permission,
requesters cannot approve their own request, and the decision is written to the audit log.
"""

import json
import logging
import re
from urllib.parse import parse_qs

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError, NotFound, Unauthorized
from app.database.models import (
    ActionRequest,
    FallbackAction,
    Membership,
    SlackConfig,
    SlackMessage,
    User,
    Workspace,
)
from app.domain.enums import Decision, RequestStatus
from app.integrations.slack import SlackError, SlackFactory, verify_signature
from app.security import secrets_box
from app.security.rbac import Permission, has_permission
from app.services import actions, audit
from app.services.audit import Actor

log = logging.getLogger(__name__)
_CHANNEL = re.compile(r"^[CG][A-Z0-9]{6,20}$")
SCOPES = ["chat:write", "users:read", "users:read.email", "channels:read", "groups:read"]
STATUS_TEXT = {
    RequestStatus.PROPOSED: "Waiting for approval",
    RequestStatus.QUEUED: "Approved. Applying in Flagsmith now.",
    RequestStatus.REJECTED: "Rejected. Nothing was changed.",
    RequestStatus.CANCELLED: "Cancelled by the requester. Nothing was changed.",
}


def _config(session: Session, ws: str) -> SlackConfig | None:
    return session.scalar(select(SlackConfig).where(SlackConfig.workspace_id == ws))


def request_url(s: Settings, slug: str) -> str:
    return f"{(s.slack_public_url or s.public_url).rstrip('/')}/api/integrations/slack/{slug}"


def manifest(s: Settings, slug: str) -> dict:
    return {
        "display_information": {"name": "FlagMesh",
                                "description": "Approve FlagMesh change requests from Slack"},
        "features": {"bot_user": {"display_name": "FlagMesh", "always_online": False}},
        "oauth_config": {"scopes": {"bot": SCOPES}},
        "settings": {"interactivity": {"is_enabled": True, "request_url": request_url(s, slug)},
                     "org_deploy_enabled": False, "socket_mode_enabled": False,
                     "token_rotation_enabled": False},
    }


def describe(session: Session, s: Settings, ws: Workspace) -> dict:
    cfg = _config(session, ws.id)
    return {"connected": bool(cfg and cfg.enabled), "channel_id": cfg.channel_id if cfg else None,
            "team_name": cfg.team_name if cfg else None,
            "token_hint": cfg.token_hint if cfg else None,
            "request_url": request_url(s, ws.slug), "manifest": manifest(s, ws.slug)}


def save(session: Session, s: Settings, ws: str, user_id: str, factory: SlackFactory, *,
         channel_id: str, bot_token: str | None, signing_secret: str | None) -> SlackConfig:
    channel_id = channel_id.strip().upper()
    if not _CHANNEL.match(channel_id):
        raise AppError("Enter the channel ID, e.g. C0123456789 (channel details, at the bottom)")
    cfg = _config(session, ws)
    if cfg is None and not (bot_token and signing_secret):
        raise AppError("The bot token and signing secret are both required")
    if bot_token and not bot_token.strip().startswith("xoxb-"):
        raise AppError("The bot token starts with xoxb-. Find it under OAuth & Permissions.")
    token = bot_token.strip() if bot_token else secrets_box.decrypt(s, cfg.bot_token_encrypted)
    try:
        client = factory(token)
        team = client.auth_test().get("team")
        client.channel_name(channel_id)
    except SlackError as exc:
        raise AppError(f"{exc}. Check the token and that the app is invited to the channel.") \
            from exc
    if cfg is None:
        cfg = SlackConfig(workspace_id=ws)
        session.add(cfg)
    if bot_token:
        cfg.bot_token_encrypted = secrets_box.encrypt(s, token)
        cfg.token_hint = f"…{token[-4:]}"
    if signing_secret:
        cfg.signing_secret_encrypted = secrets_box.encrypt(s, signing_secret.strip())
    cfg.channel_id, cfg.team_name, cfg.enabled, cfg.updated_by = channel_id, team, True, user_id
    session.flush()
    return cfg


def remove(session: Session, ws: str) -> bool:
    cfg = _config(session, ws)
    if cfg is None:
        return False
    session.delete(cfg)
    session.flush()
    return True


def _client(session: Session, s: Settings, ws: str, factory: SlackFactory):
    cfg = _config(session, ws)
    if cfg is None or not cfg.enabled:
        return None, None
    return cfg, factory(secrets_box.decrypt(s, cfg.bot_token_encrypted))


def member_status(session: Session, s: Settings, ws: str, email: str,
                  factory: SlackFactory) -> dict:
    """Whether this email has a member in the connected Slack, for the always-on join prompt."""
    cfg, client = _client(session, s, ws, factory)
    if client is None:
        return {"connected": False, "joined": None, "invite_url": s.slack_invite_url}
    try:
        client.user_by_email(email)
        joined: bool | None = True
    except SlackError as e:
        joined = False if "users_not_found" in str(e) else None
    except Exception:  # Slack unreachable: say nothing rather than guess
        joined = None
    return {"connected": True, "joined": joined, "invite_url": s.slack_invite_url}


def _fmt(state: dict | None) -> str:
    if not state:
        return "unknown"
    out = "on" if state.get("enabled") else "off"
    return f"{out}, {state['value']}" if state.get("value") not in (None, "") else out


def _env(session: Session, item) -> str:
    """The environment's name ("Production"); the key only when no name was recorded."""
    fb = session.get(FallbackAction, item.fallback_action_id) if item.fallback_action_id else None
    return fb.environment_name if fb and fb.environment_name else f"`{item.environment_key}`"


def _blocks(session: Session, s: Settings, req: ActionRequest, slug: str,
            decided: str | None = None) -> tuple[str, list[dict]]:
    who = session.get(User, req.requested_by)
    title = f"{'Fallback' if req.kind == 'mitigation' else 'Recovery'} plan needs approval"
    lines = [f"• `{i.flagsmith_feature_name}` in {_env(session, i)}: "
             f"{_fmt(i.prior_state)} → *{_fmt(i.target_state)}*"
             for i in actions.items_for(session, req.id)]
    link = f"{s.public_url.rstrip('/')}/w/{slug}/incidents/{req.incident_id}"
    blocks: list[dict] = [
        {"type": "header", "text": {"type": "plain_text", "text": title}},
        {"type": "section", "text": {"type": "mrkdwn", "text": (
            f"*Why:* {req.reason}\n*Asked by:* {who.display_name if who else 'unknown'}\n"
            + "\n".join(lines))}},
    ]
    status = STATUS_TEXT.get(req.status, f"Status: {req.status}")
    if req.status == RequestStatus.PROPOSED:
        blocks.append({"type": "actions", "elements": [
            {"type": "button", "action_id": "fm_approve", "style": "primary", "value": req.id,
             "text": {"type": "plain_text", "text": "Approve"}},
            {"type": "button", "action_id": "fm_reject", "style": "danger", "value": req.id,
             "text": {"type": "plain_text", "text": "Reject"},
             "confirm": {"title": {"type": "plain_text", "text": "Reject this plan?"},
                         "text": {"type": "plain_text", "text": "Nothing will be changed."},
                         "confirm": {"type": "plain_text", "text": "Reject"},
                         "deny": {"type": "plain_text", "text": "Keep it"}}},
            {"type": "button", "action_id": "fm_open", "url": link,
             "text": {"type": "plain_text", "text": "Open in FlagMesh"}},
        ]})
    else:
        blocks.append({"type": "section", "text": {"type": "mrkdwn", "text": f"*{status}*"
                       + (f" {decided}" if decided else "") + f"  <{link}|Open in FlagMesh>"}})
    blocks.append({"type": "context", "elements": [{"type": "mrkdwn", "text": (
        "Nobody can approve their own change. Every decision is recorded in FlagMesh.")}]})
    return f"{title}: {req.reason}", blocks


def notify(session: Session, s: Settings, ws: Workspace, req: ActionRequest,
           factory: SlackFactory, decided: str | None = None) -> None:
    """Post a new request, or refresh its message after a decision. Never raises."""
    if req.dry_run:
        return
    try:
        cfg, client = _client(session, s, ws.id, factory)
        if client is None:
            return
        text, blocks = _blocks(session, s, req, ws.slug, decided)
        msg = session.scalar(select(SlackMessage).where(SlackMessage.request_id == req.id))
        if msg:
            client.update_message(msg.channel_id, msg.ts, text, blocks)
        elif req.status == RequestStatus.PROPOSED:
            ts = client.post_message(cfg.channel_id, text, blocks)
            session.add(SlackMessage(request_id=req.id, channel_id=cfg.channel_id, ts=ts))
        session.commit()
    except Exception as exc:  # noqa: BLE001 - Slack must never block an incident response
        session.rollback()
        log.warning("slack notify failed: %s", type(exc).__name__)
        audit.record(session, workspace_id=ws.id, actor=Actor.system(),
                     action="slack.notify_failed", target_type="action_request",
                     target_id=req.id, incident_id=req.incident_id,
                     details={"error": str(exc)[:200]})
        session.commit()


def _member(session: Session, ws: str, email: str) -> tuple[User | None, str | None]:
    user = session.scalar(select(User).where(func.lower(User.email) == email.lower()))
    if user is None:
        return None, None
    m = session.scalar(select(Membership).where(Membership.workspace_id == ws,
                                                Membership.user_id == user.id))
    return user, (m.role if m else None)


def handle_interaction(session: Session, s: Settings, slug: str, body: bytes,
                       timestamp: str | None, signature: str | None,
                       factory: SlackFactory) -> None:
    ws = session.scalar(select(Workspace).where(Workspace.slug == slug))
    cfg = _config(session, ws.id) if ws else None
    if ws is None or cfg is None or not cfg.enabled:
        raise NotFound("Slack is not connected for this workspace")
    if not verify_signature(secrets_box.decrypt(s, cfg.signing_secret_encrypted), timestamp,
                            body, signature):
        raise Unauthorized("Invalid Slack signature")
    payload = json.loads(parse_qs(body.decode()).get("payload", ["{}"])[0])
    act = (payload.get("actions") or [{}])[0]
    if payload.get("type") != "block_actions" or act.get("action_id") not in (
            "fm_approve", "fm_reject"):
        return
    slack_user = payload.get("user", {}).get("id", "")
    channel = (payload.get("container") or {}).get("channel_id") or cfg.channel_id
    client = factory(secrets_box.decrypt(s, cfg.bot_token_encrypted))

    def tell(text: str) -> None:
        try:
            client.ephemeral(channel, slack_user, text)
        except SlackError:
            log.warning("slack ephemeral failed")

    try:
        email = client.user_email(slack_user)
    except SlackError:
        email = None
    user, role = _member(session, ws.id, email) if email else (None, None)
    if user is None or role is None:
        audit.record(session, workspace_id=ws.id, actor=Actor.system(),
                     action="slack.decision_refused", target_type="action_request",
                     target_id=act.get("value"), details={"reason": "no matching member"})
        session.commit()
        return tell("Your Slack email doesn't match a member of this FlagMesh workspace, "
                    "so FlagMesh can't record your decision.")
    if not has_permission(role, Permission.ACTION_APPROVE):
        return tell(f"Your FlagMesh role ({role}) can't approve or reject changes.")
    decision = Decision.APPROVE if act["action_id"] == "fm_approve" else Decision.REJECT
    try:
        req = actions.decide(session, ws.id, act.get("value", ""), decision,
                             "Decided in Slack", Actor("user", user.id))
    except AppError as exc:
        session.rollback()
        return tell(str(exc))
    notify(session, s, ws, req, factory, f"by {user.display_name}")
