"""Team directory and member management. Everyone in the workspace sees who is on the team;
admins add people, change roles, reset passwords and remove members."""

from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.database.base import get_session
from app.domain.enums import Role
from app.security.rbac import Permission, has_permission
from app.services import members

router = APIRouter(tags=["members"])
READ = Depends(require(Permission.READ))
ADMIN = Depends(require(Permission.WORKSPACE_ADMIN))


class MemberIn(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=320)
    display_name: str | None = Field(default=None, max_length=200)
    role: Role
    sign_in: Literal["password", "sso", "token"] = "password"


class RoleIn(BaseModel):
    role: Role


@router.get("/workspaces/{workspace}/members")
def list_members(p: Principal = READ, session: Session = Depends(get_session)) -> list[dict]:
    admin = has_permission(p.role, Permission.WORKSPACE_ADMIN)
    return members.directory(session, p.ws, p.user, admin)


@router.post("/workspaces/{workspace}/members", status_code=201)
def add_member(body: MemberIn, p: Principal = ADMIN,
               session: Session = Depends(get_session)) -> dict:
    return members.add(session, p.ws, p.user, body.email, body.display_name, body.role,
                       body.sign_in)


@router.put("/workspaces/{workspace}/members/{user_id}")
def change_role(user_id: str, body: RoleIn, p: Principal = ADMIN,
                session: Session = Depends(get_session)) -> dict:
    return members.change_role(session, p.ws, p.user, user_id, body.role)


@router.post("/workspaces/{workspace}/members/{user_id}/password")
def reset_password(user_id: str, p: Principal = ADMIN,
                   session: Session = Depends(get_session)) -> dict:
    return members.reset_password(session, p.ws, p.user, user_id)


@router.delete("/workspaces/{workspace}/members/{user_id}", status_code=204)
def remove_member(user_id: str, p: Principal = ADMIN,
                  session: Session = Depends(get_session)) -> Response:
    members.remove(session, p.ws, p.user, user_id)
    return Response(status_code=204)
