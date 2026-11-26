"""Incidents, state transitions and blast radius."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.core.errors import Forbidden
from app.database.base import get_session
from app.database.models import Incident, Signal
from app.domain.enums import IncidentState
from app.schemas.incidents import (
    BlastRadiusOut,
    IncidentDetail,
    IncidentOut,
    ManualIncidentIn,
    SignalOut,
    TransitionIn,
)
from app.security.rbac import Permission, has_permission, permission_phrase
from app.services import blast_radius
from app.services import incidents as svc

router = APIRouter(prefix="/workspaces/{workspace}", tags=["incidents"])
READ = Depends(require(Permission.READ))
MANAGE = Depends(require(Permission.INCIDENT_MANAGE))
DECLARE = Depends(require(Permission.INCIDENT_DECLARE))


def _out(session: Session, incident: Incident) -> IncidentOut:
    out = IncidentOut.model_validate(incident)
    out.resource_keys = [r.key for r in svc.incident_resources(session, incident.id)]
    return out


@router.get("/incidents", response_model=list[IncidentOut])
def list_incidents(p: Principal = READ, session: Session = Depends(get_session),
                   state: IncidentState | None = None,
                   limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    return [_out(session, i) for i in svc.list_incidents(session, p.ws, state, limit, offset)]


@router.post("/incidents", response_model=IncidentOut, status_code=201)
def declare(body: ManualIncidentIn, p: Principal = DECLARE,
            session: Session = Depends(get_session)):
    return _out(session, svc.create_manual(session, p.ws, body, p.actor))


@router.get("/incidents/{incident_id}", response_model=IncidentDetail)
def get_incident(incident_id: str, p: Principal = READ, session: Session = Depends(get_session)):
    incident = svc.get_incident(session, p.ws, incident_id)
    base = _out(session, incident)
    signals = [SignalOut.model_validate(s) for s in svc.incident_signals(session, incident.id)]
    return IncidentDetail(**base.model_dump(), signals=signals)


@router.post("/incidents/{incident_id}/transition", response_model=IncidentOut)
def transition(incident_id: str, body: TransitionIn, p: Principal = READ,
               session: Session = Depends(get_session)):
    """Responders and admins move incidents. Anyone who can propose backups may also mark a new
    alert suspected, so a proposal can start; approving still needs a second person."""
    if not has_permission(p.role, Permission.INCIDENT_MANAGE):
        incident = svc.get_incident(session, p.ws, incident_id)
        triage = (incident.state == IncidentState.ALERT and body.state == IncidentState.SUSPECTED
                  and has_permission(p.role, Permission.ACTION_PROPOSE))
        if not triage:
            raise Forbidden(f"Your role ({p.role.title()}) can't "
                            f"{permission_phrase(Permission.INCIDENT_MANAGE)}. It can mark a new "
                            "alert suspected; an incident commander confirms and resolves.")
    return _out(session, svc.transition(session, p.ws, incident_id, body, p.actor))


@router.get("/incidents/{incident_id}/blast-radius", response_model=BlastRadiusOut)
def incident_blast_radius(incident_id: str, p: Principal = READ,
                          session: Session = Depends(get_session)):
    incident = svc.get_incident(session, p.ws, incident_id)
    keys = [r.key for r in svc.incident_resources(session, incident.id)]
    return blast_radius.compute(session, p.ws, keys)


@router.get("/signals", response_model=list[SignalOut])
def list_signals(p: Principal = READ, session: Session = Depends(get_session),
                 limit: int = Query(100, ge=1, le=500)):
    """Raw evidence received from integrations, newest first."""
    stmt = (select(Signal).where(Signal.workspace_id == p.ws)
            .order_by(Signal.last_received_at.desc()).limit(limit))
    return list(session.scalars(stmt))


@router.get("/blast-radius", response_model=BlastRadiusOut)
def ad_hoc_blast_radius(resource: list[str] = Query(min_length=1), p: Principal = READ,
                        session: Session = Depends(get_session)):
    """What-if analysis for one or more resources, without an incident."""
    return blast_radius.compute(session, p.ws, resource)
