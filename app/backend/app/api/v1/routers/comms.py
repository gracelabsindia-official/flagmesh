"""Alerts (each person's own subscriptions) and reports (one-click, shareable snapshots)."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.core.config import Settings, get_settings
from app.database.base import get_session
from app.integrations.slack import SlackFactory, get_slack_factory
from app.security.rbac import Permission
from app.services import alerts, reports

router = APIRouter(prefix="/workspaces/{workspace}", tags=["alerts", "reports"])
public = APIRouter(prefix="/public", tags=["reports"])
READ = Depends(require(Permission.READ))
SHARE = Depends(require(Permission.REPORT_SHARE))


class AlertIn(BaseModel):
    channel: Literal["slack", "email", "teams"]
    target: str | None = Field(default=None, max_length=2000)
    events: list[str] = Field(min_length=1, max_length=10)
    min_severity: Literal["critical", "high", "medium", "all"] = "high"


class AlertPatch(BaseModel):
    enabled: bool | None = None
    events: list[str] | None = Field(default=None, max_length=10)
    min_severity: Literal["critical", "high", "medium", "all"] | None = None


@router.get("/alerts")
def my_alerts(p: Principal = READ, session: Session = Depends(get_session),
              s: Settings = Depends(get_settings)) -> dict:
    return {"capabilities": alerts.capabilities(session, s, p.ws, p.user, p.role),
            "subscriptions": alerts.listing(session, p.ws, p.user.id),
            "deliveries": alerts.deliveries(session, p.ws, p.user.id)}


@router.post("/alerts", status_code=201)
def subscribe(body: AlertIn, p: Principal = READ, session: Session = Depends(get_session),
              s: Settings = Depends(get_settings)) -> dict:
    return alerts.create(session, s, p.ws, p.user, **body.model_dump(), role=p.role)


@router.patch("/alerts/{sub_id}")
def change_alert(sub_id: str, body: AlertPatch, p: Principal = READ,
                 session: Session = Depends(get_session)) -> dict:
    return alerts.update(session, p.ws, p.user.id, sub_id, **body.model_dump())


@router.delete("/alerts/{sub_id}", status_code=204)
def remove_alert(sub_id: str, p: Principal = READ,
                 session: Session = Depends(get_session)) -> None:
    alerts.remove(session, p.ws, p.user.id, sub_id)


@router.post("/alerts/{sub_id}/test")
def test_alert(sub_id: str, p: Principal = READ, session: Session = Depends(get_session),
               s: Settings = Depends(get_settings),
               factory: SlackFactory = Depends(get_slack_factory)) -> dict:
    return alerts.send_test(session, s, p.ws, p.user.id, sub_id, factory)


class ReportIn(BaseModel):
    template: Literal["exec_brief", "post_incident", "monthly", "vendor_risk"]
    incident_id: str | None = Field(default=None, max_length=32)
    days: int = Field(default=30, ge=7, le=365)
    notes: str | None = Field(default=None, max_length=4000)


class ShareIn(BaseModel):
    days: Literal[1, 7, 30, 90] = 7


class SendIn(BaseModel):
    channel: Literal["email", "slack"]
    to: list[str] = Field(default_factory=list, max_length=20)


@router.get("/reports")
def list_reports(p: Principal = READ, session: Session = Depends(get_session)) -> dict:
    return {"templates": reports.templates(p.role), "reports": reports.listing(session, p.ws)}


@router.post("/reports", status_code=201)
def generate_report(body: ReportIn, p: Principal = READ,
                    session: Session = Depends(get_session)) -> dict:
    return reports.generate(session, p.ws, p.user.id, **body.model_dump(), role=p.role)


@router.get("/reports/{report_id}")
def get_report(report_id: str, p: Principal = READ,
               session: Session = Depends(get_session)) -> dict:
    return reports.out(reports.get(session, p.ws, report_id), full=True)


@router.post("/reports/{report_id}/share")
def share_report(report_id: str, body: ShareIn, p: Principal = SHARE,
                 session: Session = Depends(get_session)) -> dict:
    return reports.share(session, p.ws, p.user.id, report_id, body.days)


@router.delete("/reports/{report_id}/share")
def unshare_report(report_id: str, p: Principal = SHARE,
                   session: Session = Depends(get_session)) -> dict:
    return reports.unshare(session, p.ws, p.user.id, report_id)


@router.post("/reports/{report_id}/send")
def send_report(report_id: str, body: SendIn, p: Principal = SHARE,
                session: Session = Depends(get_session), s: Settings = Depends(get_settings),
                factory: SlackFactory = Depends(get_slack_factory)) -> dict:
    return reports.send(session, s, p.ws, p.user.id, report_id, channel=body.channel,
                        to=body.to, slack_factory=factory)


@public.get("/reports/{token}")
def public_report(token: str, session: Session = Depends(get_session)) -> dict:
    """A shared report. No sign-in: the unguessable, expiring token is the permission."""
    return reports.public(session, token)
