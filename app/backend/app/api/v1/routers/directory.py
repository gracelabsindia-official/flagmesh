"""Admin API for company directory sync (Team & access, Directory)."""

from typing import Literal

from fastapi import APIRouter, Depends, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.core.config import Settings, get_settings
from app.database.base import get_session
from app.domain.enums import Role
from app.integrations.google_directory import GoogleDirectory
from app.security.rbac import Permission
from app.services import directory as core
from app.services import directory_admin as svc

router = APIRouter(tags=["directory"])
ADMIN = Depends(require(Permission.WORKSPACE_ADMIN))


def google_factory():
    """Overridden in tests with a fake Google transport."""
    return lambda key, admin: GoogleDirectory(key, admin)


class ScimConnectIn(BaseModel):
    provider: Literal["entra", "okta", "scim"]


class GoogleGroupIn(BaseModel):
    email: str = Field(max_length=320)
    role: Role | None = None


class GoogleConnectIn(BaseModel):
    service_account_json: str | None = Field(default=None, max_length=20000)
    admin_email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=320)
    groups: list[GoogleGroupIn] = Field(min_length=1, max_length=50)


class RoleIn(BaseModel):
    role: Role | None


def _out(session: Session, s: Settings, ws_id: str, token: str | None = None) -> dict:
    d = core.for_workspace(session, ws_id)
    scim_url = f"{s.public_url.rstrip('/')}/api/scim/v2"
    if d is None:
        return {"connected": False, "scim_url": scim_url}
    return {"connected": True, "scim_url": scim_url, **core.summary(session, d),
            **({"token": token} if token else {})}


@router.get("/workspaces/{workspace}/directory")
def get_directory(p: Principal = ADMIN, session: Session = Depends(get_session),
                  s: Settings = Depends(get_settings)) -> dict:
    return _out(session, s, p.ws)


@router.post("/workspaces/{workspace}/directory", status_code=201)
def connect_scim(body: ScimConnectIn, p: Principal = ADMIN, session: Session = Depends(get_session),
                 s: Settings = Depends(get_settings)) -> dict:
    _, token = svc.connect_scim(session, p.ws, p.user, body.provider)
    return _out(session, s, p.ws, token)


@router.put("/workspaces/{workspace}/directory/google")
async def connect_google(body: GoogleConnectIn, p: Principal = ADMIN,
                         session: Session = Depends(get_session),
                         s: Settings = Depends(get_settings), factory=Depends(google_factory)):
    groups = [g.model_dump() for g in body.groups]
    await run_in_threadpool(svc.connect_google, session, s, p.ws, p.user,
                            body.service_account_json, body.admin_email, groups, factory)
    return _out(session, s, p.ws)


@router.post("/workspaces/{workspace}/directory/token")
def rotate_token(p: Principal = ADMIN, session: Session = Depends(get_session),
                 s: Settings = Depends(get_settings)) -> dict:
    return _out(session, s, p.ws, svc.rotate_token(session, p.ws, p.user))


@router.post("/workspaces/{workspace}/directory/sync")
async def sync_now(p: Principal = ADMIN, session: Session = Depends(get_session),
                   s: Settings = Depends(get_settings), factory=Depends(google_factory)):
    await run_in_threadpool(svc.resync, session, s, p.ws, p.user, factory)
    return _out(session, s, p.ws)


@router.put("/workspaces/{workspace}/directory/groups/{group_id}")
def set_group_role(group_id: str, body: RoleIn, p: Principal = ADMIN,
                   session: Session = Depends(get_session), s: Settings = Depends(get_settings)):
    svc.set_group_role(session, p.ws, p.user, group_id, body.role)
    return _out(session, s, p.ws)


@router.put("/workspaces/{workspace}/directory/default-role")
def set_default_role(body: RoleIn, p: Principal = ADMIN, session: Session = Depends(get_session),
                     s: Settings = Depends(get_settings)):
    svc.set_default_role(session, p.ws, p.user, body.role)
    return _out(session, s, p.ws)


@router.delete("/workspaces/{workspace}/directory", status_code=204)
def disconnect(p: Principal = ADMIN, session: Session = Depends(get_session)) -> Response:
    svc.disconnect(session, p.ws, p.user)
    return Response(status_code=204)
