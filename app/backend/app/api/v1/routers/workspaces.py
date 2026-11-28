"""The workspaces a person belongs to, and creating another one.

Each workspace can use its own Flagsmith account (Settings, Connections), so one FlagMesh can
serve several Flagsmith organisations: one workspace per organisation or team.
"""

import secrets

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import current_user
from app.core.errors import Conflict, Forbidden
from app.database.base import get_session
from app.database.models import Connection, Membership, User, Workspace
from app.domain.enums import Role
from app.security.rbac import Permission, permissions_for
from app.services import audit
from app.services.audit import Actor

router = APIRouter(tags=["workspace"])
USER = Depends(current_user)


class WorkspaceIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,62}$")
    name: str = Field(min_length=2, max_length=120)


def _rows(session: Session, user: User) -> list[dict]:
    rows = session.execute(
        select(Workspace, Membership.role).join(Membership, Membership.workspace_id == Workspace.id)
        .where(Membership.user_id == user.id).order_by(Workspace.name)).all()
    own = set(session.scalars(select(Connection.workspace_id).where(
        Connection.kind == "flagsmith", Connection.enabled.is_(True))))
    return [{"slug": ws.slug, "name": ws.name, "role": role,
             "flagsmith": "own account" if ws.id in own
             else "not connected" if ws.open_signup else "server default"} for ws, role in rows]


@router.get("/workspaces")
def my_workspaces(user: User = USER, session: Session = Depends(get_session)) -> list[dict]:
    return _rows(session, user)


@router.post("/workspaces", status_code=201)
def create_workspace(body: WorkspaceIn, user: User = USER,
                     session: Session = Depends(get_session)) -> dict:
    """Platform admins and owners can add a workspace; they become its owner."""
    roles = session.scalars(select(Membership.role).where(Membership.user_id == user.id))
    if not any(Permission.WORKSPACE_ADMIN in permissions_for(r) for r in roles):
        raise Forbidden("Only platform admins and owners can add a workspace")
    if session.scalar(select(Workspace).where(Workspace.slug == body.slug)):
        raise Conflict("That workspace name is taken")
    ws = Workspace(slug=body.slug, name=body.name, intake_secret=secrets.token_urlsafe(32))
    session.add(ws)
    session.flush()
    session.add(Membership(user_id=user.id, workspace_id=ws.id, role=Role.ADMIN))
    audit.record(session, workspace_id=ws.id, actor=Actor("user", user.id),
                 action="workspace.created", target_type="workspace", target_id=ws.id,
                 details={"owner": user.id, "via": "settings"})
    session.commit()
    return {"slug": ws.slug, "name": ws.name, "role": Role.ADMIN, "flagsmith": "server default"}
