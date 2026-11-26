"""Signal intake, deduplication, correlation and incident state transitions.

Rules (decisions/ARCHITECTURE.md section 5):
- Dedup by (workspace, source, fingerprint); repeats update the existing signal.
- A firing signal joins the open incident (alert/suspected/confirmed) for the same resource,
  otherwise opens a new incident in state ALERT. Signals never confirm an incident.
- A resolved signal records observed health but never resolves an incident or triggers recovery.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import Conflict, NotFound
from app.database.models import Incident, IncidentResource, Resource, Signal
from app.domain.enums import (
    ALLOWED_TRANSITIONS,
    Health,
    IncidentState,
    SignalStatus,
)
from app.repositories import registry as repo
from app.schemas.incidents import ManualIncidentIn, TransitionIn, WebhookSignalIn
from app.services import audit
from app.services.audit import Actor

OPEN_STATES = (IncidentState.ALERT, IncidentState.SUSPECTED, IncidentState.CONFIRMED)


def _correlation_key(resource_key: str) -> str:
    return f"resource:{resource_key}"


def _open_incident(session: Session, ws: str, resource_key: str) -> Incident | None:
    stmt = (
        select(Incident)
        .where(
            Incident.workspace_id == ws,
            Incident.correlation_key == _correlation_key(resource_key),
            Incident.state.in_(OPEN_STATES),
        )
        .order_by(Incident.detected_at.desc())
    )
    return session.scalars(stmt).first()


def _has_other_firing(session: Session, ws: str, resource_key: str, exclude_id: str) -> bool:
    stmt = select(Signal.id).where(
        Signal.workspace_id == ws,
        Signal.resource_key == resource_key,
        Signal.status == SignalStatus.FIRING,
        Signal.id != exclude_id,
    )
    return session.scalar(stmt.limit(1)) is not None


def _set_health(resource: Resource, health: Health, source: str) -> None:
    resource.health = health
    resource.health_source = source
    resource.health_observed_at = utcnow()


def ingest_signal(
    session: Session, ws: str, source: str, signal: WebhookSignalIn, payload: dict[str, Any]
) -> tuple[Signal, Incident | None]:
    """Persist one normalised signal. Caller commits."""
    resource = repo.resource_by_key(session, ws, signal.resource_key)
    now = utcnow()
    existing = session.scalar(
        select(Signal).where(
            Signal.workspace_id == ws, Signal.source == source,
            Signal.fingerprint == signal.fingerprint,
        )
    )
    if existing:
        existing.status = signal.status
        existing.severity = signal.severity
        existing.summary = signal.summary or existing.summary
        existing.last_received_at = now
        existing.receive_count += 1
        existing.payload = payload
        record = existing
    else:
        record = Signal(
            workspace_id=ws, source=source, fingerprint=signal.fingerprint,
            resource_key=signal.resource_key, status=signal.status, severity=signal.severity,
            summary=signal.summary,
            evidence_url=str(signal.evidence_url) if signal.evidence_url else None,
            starts_at=signal.starts_at or now, last_received_at=now, payload=payload,
        )
        session.add(record)
        session.flush()

    incident = None
    if signal.status == SignalStatus.FIRING:
        _set_health(resource, signal.health or Health.DEGRADED, source)
        incident = record.incident_id and session.get(Incident, record.incident_id)
        if not incident or incident.state not in OPEN_STATES:
            incident = _open_incident(session, ws, resource.key) or _new_incident(
                session, ws, source, resource, signal, record.starts_at, now
            )
        record.incident_id = incident.id
    elif not _has_other_firing(session, ws, resource.key, record.id):
        _set_health(resource, signal.health or Health.HEALTHY, source)

    audit.record(
        session, workspace_id=ws, actor=Actor("integration", source),
        action=f"signal.{signal.status}", target_type="resource", target_id=resource.id,
        incident_id=record.incident_id, outcome="info",
        details={"fingerprint": signal.fingerprint, "dedup": existing is not None,
                 "health": resource.health},
    )
    return record, incident


def _new_incident(
    session: Session, ws: str, source: str, resource: Resource, signal: WebhookSignalIn,
    started: datetime, now: datetime,
) -> Incident:
    incident = Incident(
        workspace_id=ws,
        # First line of the summary only: senders put a headline there and details below.
        title=signal.summary.split("\n", 1)[0][:300] or f"{resource.name} signal from {source}",
        state=IncidentState.ALERT, severity=signal.severity, source=source,
        correlation_key=_correlation_key(resource.key), started_at=started, detected_at=now,
    )
    session.add(incident)
    session.flush()
    session.add(IncidentResource(incident_id=incident.id, resource_id=resource.id))
    audit.record(session, workspace_id=ws, actor=Actor("integration", source),
                 action="incident.opened", target_type="incident", target_id=incident.id,
                 incident_id=incident.id, details={"resource": resource.key, "state": "alert"})
    return incident


def create_manual(session: Session, ws: str, data: ManualIncidentIn, actor: Actor) -> Incident:
    if data.state not in (IncidentState.ALERT, IncidentState.SUSPECTED, IncidentState.CONFIRMED):
        raise Conflict("Manual incidents must start as alert, suspected or confirmed")
    resources = repo.resources_by_keys(session, ws, data.resource_keys)
    now = utcnow()
    incident = Incident(
        workspace_id=ws, title=data.title, summary=data.summary, state=data.state,
        category=data.category, severity=data.severity, source="manual",
        correlation_key=_correlation_key(data.resource_keys[0]), started_at=now, detected_at=now,
    )
    session.add(incident)
    session.flush()
    for r in resources:
        session.add(IncidentResource(incident_id=incident.id, resource_id=r.id))
        if data.resource_health:
            _set_health(r, data.resource_health, "manual")
    audit.record(session, workspace_id=ws, actor=actor, action="incident.declared",
                 target_type="incident", target_id=incident.id, incident_id=incident.id,
                 details={"resources": data.resource_keys, "state": data.state,
                          "category": data.category})
    session.commit()
    return incident


def get_incident(session: Session, ws: str, incident_id: str) -> Incident:
    incident = session.get(Incident, incident_id)
    if incident is None or incident.workspace_id != ws:
        raise NotFound("Incident not found")
    return incident


def incident_resources(session: Session, incident_id: str) -> list[Resource]:
    stmt = (
        select(Resource)
        .join(IncidentResource, IncidentResource.resource_id == Resource.id)
        .where(IncidentResource.incident_id == incident_id)
        .order_by(Resource.key)
    )
    return list(session.scalars(stmt))


def list_incidents(
    session: Session, ws: str, state: IncidentState | None, limit: int, offset: int
) -> list[Incident]:
    stmt = select(Incident).where(Incident.workspace_id == ws)
    if state:
        stmt = stmt.where(Incident.state == state)
    stmt = stmt.order_by(Incident.detected_at.desc()).limit(limit).offset(offset)
    return list(session.scalars(stmt))


def incident_signals(session: Session, incident_id: str) -> list[Signal]:
    stmt = select(Signal).where(Signal.incident_id == incident_id).order_by(Signal.starts_at)
    return list(session.scalars(stmt))


def transition(
    session: Session, ws: str, incident_id: str, data: TransitionIn, actor: Actor
) -> Incident:
    incident = get_incident(session, ws, incident_id)
    current = IncidentState(incident.state)
    if data.state not in ALLOWED_TRANSITIONS[current]:
        raise Conflict(f"Cannot move incident from {current} to {data.state}")
    incident.state = data.state
    if data.category:
        incident.category = data.category
    if data.state == IncidentState.RESOLVED:
        incident.resolved_at = utcnow()
    audit.record(session, workspace_id=ws, actor=actor, action="incident.transitioned",
                 target_type="incident", target_id=incident.id, incident_id=incident.id,
                 details={"from": current, "to": data.state, "note": data.note,
                          "category": data.category})
    session.commit()
    return incident

