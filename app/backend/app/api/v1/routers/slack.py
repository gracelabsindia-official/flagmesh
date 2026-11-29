"""Slack approvals: settings for administrators and the signed interaction endpoint."""

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.core.config import Settings, get_settings
from app.database.base import get_session
from app.integrations.slack import SlackFactory, get_slack_factory
from app.security.rbac import Permission
from app.services import audit
from app.services import slack_approvals as svc

router = APIRouter(tags=["slack"])
ADMIN = Depends(require(Permission.WORKSPACE_ADMIN))


class SlackIn(BaseModel):
    channel_id: str = Field(min_length=7, max_length=32)
    bot_token: str | None = Field(default=None, max_length=300)
    signing_secret: str | None = Field(default=None, max_length=200)


class SlackOut(BaseModel):
    connected: bool
    channel_id: str | None
    team_name: str | None
    token_hint: str | None
    request_url: str
    manifest: dict


class SlackMeOut(BaseModel):
    connected: bool
    joined: bool | None  # None: Slack could not be asked
    invite_url: str | None


@router.get("/workspaces/{workspace}/slack/me", response_model=SlackMeOut)
def slack_me(p: Principal = Depends(require(Permission.READ)),
             session: Session = Depends(get_session), s: Settings = Depends(get_settings),
             factory: SlackFactory = Depends(get_slack_factory)):
    """Is the signed-in person in the workspace's Slack (same email)? Drives the join prompt."""
    return svc.member_status(session, s, p.workspace.id, p.user.email, factory)


@router.get("/workspaces/{workspace}/slack", response_model=SlackOut)
def get_slack(p: Principal = ADMIN, session: Session = Depends(get_session),
              s: Settings = Depends(get_settings)):
    return svc.describe(session, s, p.workspace)


@router.put("/workspaces/{workspace}/slack", response_model=SlackOut)
def put_slack(body: SlackIn, p: Principal = ADMIN, session: Session = Depends(get_session),
              s: Settings = Depends(get_settings),
              factory: SlackFactory = Depends(get_slack_factory)):
    svc.save(session, s, p.ws, p.actor.id or "", factory, channel_id=body.channel_id,
             bot_token=body.bot_token or None, signing_secret=body.signing_secret or None)
    audit.record(session, workspace_id=p.ws, actor=p.actor, action="slack.configured",
                 target_type="slack", target_id=body.channel_id.strip().upper(),
                 details={"token_changed": bool(body.bot_token),
                          "secret_changed": bool(body.signing_secret)})
    session.commit()
    return svc.describe(session, s, p.workspace)


@router.delete("/workspaces/{workspace}/slack", response_model=SlackOut)
def delete_slack(p: Principal = ADMIN, session: Session = Depends(get_session),
                 s: Settings = Depends(get_settings)):
    if svc.remove(session, p.ws):
        audit.record(session, workspace_id=p.ws, actor=p.actor, action="slack.removed",
                     target_type="slack", target_id=p.ws, details={})
        session.commit()
    return svc.describe(session, s, p.workspace)


@router.post("/integrations/slack/{workspace}/interactions")
async def interactions(workspace: str, request: Request,
                       x_slack_request_timestamp: str | None = Header(default=None),
                       x_slack_signature: str | None = Header(default=None),
                       session: Session = Depends(get_session),
                       s: Settings = Depends(get_settings),
                       factory: SlackFactory = Depends(get_slack_factory)):
    body = await request.body()
    svc.handle_interaction(session, s, workspace, body, x_slack_request_timestamp,
                           x_slack_signature, factory)
    return {}
