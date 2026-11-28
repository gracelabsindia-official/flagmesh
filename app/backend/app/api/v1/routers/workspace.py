"""Current principal, audit log and service health."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.api.v1.dependencies.flagsmith import workspace_flagsmith
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.database.base import get_session
from app.database.models import AuditEvent
from app.integrations.flagsmith.client import FlagsmithClient
from app.schemas.actions import AuditEventOut, AuditVerifyOut
from app.security.rbac import Permission, permissions_for
from app.services import audit

router = APIRouter(tags=["workspace"])
READ = Depends(require(Permission.READ))


@router.get("/healthz", include_in_schema=False)
def healthz():
    return {"status": "ok"}


@router.get("/readyz", include_in_schema=False)
def readyz(session: Session = Depends(get_session)):
    try:
        session.execute(text("SELECT 1"))
    except Exception as exc:  # noqa: BLE001
        raise AppError("Database unavailable") from exc
    return {"status": "ready"}


def flagsmith_ui(s: Settings) -> str:
    """Browser address of Flagsmith; empty when it cannot be known (an internal host name)."""
    if s.flagsmith_ui_url:
        return s.flagsmith_ui_url.rstrip("/")
    api = s.flagsmith_api_url.rstrip("/")
    if "api.flagsmith.com" in api:
        return "https://app.flagsmith.com"
    base = api.removesuffix("/api/v1")
    host = base.split("//", 1)[-1].split("/")[0].split(":")[0]
    return base if host == "localhost" or "." in host else ""


@router.get("/workspaces/{workspace}/me")
def me(p: Principal = READ, flagsmith: FlagsmithClient = Depends(workspace_flagsmith),
       s: Settings = Depends(get_settings)):
    return {
        "user": {"id": p.user.id, "email": p.user.email, "display_name": p.user.display_name,
                 "break_glass": p.user.is_break_glass},
        "workspace": {"slug": p.workspace.slug, "name": p.workspace.name,
                      "required_approvals": p.workspace.required_approvals,
                      "read_only": s.is_read_only(p.workspace.slug)},
        "role": p.role,
        # A read-only workspace (the public demo) grants reading only, whatever the role.
        "permissions": ["read"] if s.is_read_only(p.workspace.slug) else permissions_for(p.role),
        # Configuration status only; the key itself is never returned.
        "integrations": {"flagsmith": {"configured": flagsmith.configured,
                                      "ui_url": flagsmith_ui(s)}},
    }


@router.get("/workspaces/{workspace}/audit", response_model=list[AuditEventOut])
def list_audit(p: Principal = READ, session: Session = Depends(get_session),
               incident_id: str | None = None,
               before_seq: int | None = Query(None, ge=1),
               limit: int = Query(100, ge=1, le=500)):
    stmt = select(AuditEvent).where(AuditEvent.workspace_id == p.ws)
    if incident_id:
        stmt = stmt.where(AuditEvent.incident_id == incident_id)
    if before_seq:
        stmt = stmt.where(AuditEvent.seq < before_seq)
    return list(session.scalars(stmt.order_by(AuditEvent.seq.desc()).limit(limit)))


@router.get("/workspaces/{workspace}/audit/verify", response_model=AuditVerifyOut)
def verify_audit(p: Principal = READ, session: Session = Depends(get_session)):
    ok, bad = audit.verify_chain(session, p.ws)
    return AuditVerifyOut(ok=ok, first_bad_seq=bad)
