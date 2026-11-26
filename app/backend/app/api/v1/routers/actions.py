"""Mitigation/recovery requests and approvals."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.api.v1.dependencies.flagsmith import workspace_flagsmith
from app.core.config import Settings, get_settings
from app.database.base import get_session
from app.database.models import ActionRequest
from app.domain.enums import RequestStatus
from app.integrations.flagsmith.client import FlagsmithClient
from app.integrations.slack import SlackFactory, get_slack_factory
from app.schemas.actions import (
    ActionItemOut,
    ActionRequestOut,
    ApprovalOut,
    DecisionIn,
    MitigationIn,
    RecoveryIn,
)
from app.security.rbac import Permission
from app.services import actions as svc
from app.services import slack_approvals

router = APIRouter(prefix="/workspaces/{workspace}", tags=["actions"])
READ = Depends(require(Permission.READ))
PROPOSE = Depends(require(Permission.ACTION_PROPOSE))
APPROVE = Depends(require(Permission.ACTION_APPROVE))
SLACK = Depends(get_slack_factory)
SETTINGS = Depends(get_settings)


def _out(session: Session, req: ActionRequest) -> ActionRequestOut:
    out = ActionRequestOut.model_validate(req)
    out.items = [ActionItemOut.model_validate(i) for i in svc.items_for(session, req.id)]
    out.approvals = [ApprovalOut.model_validate(a) for a in svc.approvals_for(session, req.id)]
    return out


@router.get("/action-requests", response_model=list[ActionRequestOut])
def list_requests(p: Principal = READ, session: Session = Depends(get_session),
                  incident_id: str | None = None, status: RequestStatus | None = None):
    return [_out(session, r) for r in svc.list_requests(session, p.ws, incident_id, status)]


@router.get("/action-requests/{request_id}", response_model=ActionRequestOut)
def get_request(request_id: str, p: Principal = READ, session: Session = Depends(get_session)):
    return _out(session, svc.get_request(session, p.ws, request_id))


@router.post("/incidents/{incident_id}/mitigations", response_model=ActionRequestOut,
             status_code=201)
def propose_mitigation(incident_id: str, body: MitigationIn, p: Principal = PROPOSE,
                       session: Session = Depends(get_session),
                       flagsmith: FlagsmithClient = Depends(workspace_flagsmith),
                       s: Settings = SETTINGS, slack: SlackFactory = SLACK):
    req = svc.propose_mitigation(session, p.ws, incident_id, body, p.actor, flagsmith)
    slack_approvals.notify(session, s, p.workspace, req, slack)
    return _out(session, req)


@router.post("/action-requests/{request_id}/recovery", response_model=ActionRequestOut,
             status_code=201)
def propose_recovery(request_id: str, body: RecoveryIn, p: Principal = PROPOSE,
                     session: Session = Depends(get_session),
                     flagsmith: FlagsmithClient = Depends(workspace_flagsmith),
                     s: Settings = SETTINGS, slack: SlackFactory = SLACK):
    req = svc.propose_recovery(session, p.ws, request_id, body, p.actor, flagsmith)
    slack_approvals.notify(session, s, p.workspace, req, slack)
    return _out(session, req)


@router.post("/action-requests/{request_id}/decisions", response_model=ActionRequestOut)
def decide(request_id: str, body: DecisionIn, p: Principal = APPROVE,
           session: Session = Depends(get_session), s: Settings = SETTINGS,
           slack: SlackFactory = SLACK):
    req = svc.decide(session, p.ws, request_id, body.decision, body.comment, p.actor)
    slack_approvals.notify(session, s, p.workspace, req, slack, f"by {p.user.email}")
    return _out(session, req)


@router.post("/action-requests/{request_id}/cancel", response_model=ActionRequestOut)
def cancel(request_id: str, p: Principal = PROPOSE, session: Session = Depends(get_session),
           s: Settings = SETTINGS, slack: SlackFactory = SLACK):
    req = svc.cancel(session, p.ws, request_id, p.actor)
    slack_approvals.notify(session, s, p.workspace, req, slack)
    return _out(session, req)
