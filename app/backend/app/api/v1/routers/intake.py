"""Signal intake endpoints. Authenticated by workspace intake secret, not user tokens."""

import json

from fastapi import APIRouter, Depends, Header, Path, Query, Request
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError, NotFound, Unauthorized
from app.database.base import get_session
from app.database.models import Resource, Workspace
from app.integrations import alertmanager, vendors
from app.schemas.incidents import IntakeResult, WebhookSignalIn
from app.security import signatures
from app.services import incidents as svc

router = APIRouter(prefix="/intake", tags=["intake"])
MAX_BODY_BYTES = 1_000_000
VENDOR_PATTERN = r"^(grafana|datadog|pagerduty|opsgenie|incident_io|airflow|datahub)$"


def _workspace(session: Session, slug: str) -> Workspace:
    ws = session.scalar(select(Workspace).where(Workspace.slug == slug))
    if ws is None:
        raise NotFound("Workspace not found")
    return ws


async def _body(request: Request) -> bytes:
    body = await request.body()
    if len(body) > MAX_BODY_BYTES:
        raise AppError("Payload too large")
    return body


def _json(body: bytes) -> dict:
    try:
        data = json.loads(body)
    except ValueError as exc:
        raise AppError("Body is not valid JSON") from exc
    if not isinstance(data, dict):
        raise AppError("Body must be a JSON object")
    return data


def _ingest_all(session: Session, ws: Workspace, source: str, signals, payload) -> list[str]:
    incident_ids: list[str] = []
    for signal in signals:
        _, incident = svc.ingest_signal(session, ws.id, source, signal, payload)
        if incident and incident.id not in incident_ids:
            incident_ids.append(incident.id)
    session.commit()
    return incident_ids


def _registered_only(session: Session, ws: Workspace, signals, ignored):
    registered = set(session.scalars(
        select(Resource.key).where(Resource.workspace_id == ws.id,
                                   Resource.key.in_([s.resource_key for s in signals]))
    ))
    known = [s for s in signals if s.resource_key in registered]
    ignored = ignored + [{"resource": s.resource_key, "reason": "resource not registered"}
                         for s in signals if s.resource_key not in registered]
    return known, ignored


def _authorised(ws: Workspace, authorization: str | None, token: str | None) -> None:
    # Bearer header preferred; ?token= exists for tools that cannot set headers.
    if signatures.bearer_matches(ws.intake_secret, authorization):
        return
    if token and signatures.bearer_matches(ws.intake_secret, f"Bearer {token}"):
        return
    raise Unauthorized("Invalid intake credentials")


@router.post("/alertmanager/{workspace}", response_model=IntakeResult)
async def alertmanager_webhook(
    request: Request,
    workspace: str = Path(pattern=r"^[a-z0-9-]{1,64}$"),
    authorization: str | None = Header(default=None),
    session: Session = Depends(get_session),
):
    ws = _workspace(session, workspace)
    _authorised(ws, authorization, None)
    payload = _json(await _body(request))
    try:
        signals, ignored = alertmanager.normalise(payload)
    except ValidationError as exc:
        raise AppError("Invalid Alertmanager payload", details=exc.errors()[:5]) from exc
    known, ignored = _registered_only(session, ws, signals, ignored)
    incidents = _ingest_all(session, ws, "alertmanager", known, payload)
    return IntakeResult(accepted=len(known), incidents=incidents, ignored=ignored)


@router.post("/webhook/{workspace}", response_model=IntakeResult)
async def signed_webhook(
    request: Request,
    workspace: str = Path(pattern=r"^[a-z0-9-]{1,64}$"),
    x_flagmesh_signature: str | None = Header(default=None),
    x_flagmesh_timestamp: str | None = Header(default=None),
    session: Session = Depends(get_session),
):
    ws = _workspace(session, workspace)
    body = await _body(request)
    if not signatures.verify(ws.intake_secret, body, x_flagmesh_signature, x_flagmesh_timestamp,
                             get_settings().webhook_tolerance_seconds):
        raise Unauthorized("Invalid or expired signature")
    payload = _json(body)
    try:
        signal = WebhookSignalIn.model_validate(payload)
    except ValidationError as exc:
        raise AppError("Invalid webhook payload", details=exc.errors()[:5]) from exc
    try:
        incidents = _ingest_all(session, ws, "webhook", [signal], payload)
    except NotFound as exc:
        session.rollback()
        raise AppError(exc.message, details="Register the resource before sending signals") from exc
    return IntakeResult(accepted=1, incidents=incidents, ignored=[])


@router.post("/{vendor}/{workspace}", response_model=IntakeResult)
async def vendor_webhook(
    request: Request,
    vendor: str = Path(pattern=VENDOR_PATTERN),
    workspace: str = Path(pattern=r"^[a-z0-9-]{1,64}$"),
    authorization: str | None = Header(default=None),
    token: str | None = Query(default=None, max_length=200),
    session: Session = Depends(get_session),
):
    """Native webhooks from monitoring and on-call tools. See app/integrations/vendors.py."""
    ws = _workspace(session, workspace)
    _authorised(ws, authorization, token)
    payload = _json(await _body(request))
    try:
        signals, ignored = vendors.ADAPTERS[vendor](payload)
    except ValidationError as exc:
        raise AppError(f"Invalid {vendor} payload", details=exc.errors()[:5]) from exc
    known, ignored = _registered_only(session, ws, signals, ignored)
    incidents = _ingest_all(session, ws, vendor, known, payload)
    return IntakeResult(accepted=len(known), incidents=incidents, ignored=ignored)
