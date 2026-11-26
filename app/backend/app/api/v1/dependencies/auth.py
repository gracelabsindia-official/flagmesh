"""Authentication and workspace-scoped authorisation for API routes.

The workspace is taken from the path, and access is granted only if the authenticated user
holds a membership there. Client input alone never selects a tenant.
"""

from collections.abc import Callable
from dataclasses import dataclass

from fastapi import Depends, Header, Path
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import as_utc, utcnow
from app.core.errors import Forbidden, NotFound, Unauthorized
from app.database.base import get_session
from app.database.models import ApiToken, Membership, User, Workspace
from app.security.rbac import Permission, has_permission, permission_phrase
from app.security.tokens import hash_token
from app.services.audit import Actor


@dataclass(frozen=True)
class Principal:
    user: User
    workspace: Workspace
    role: str

    @property
    def actor(self) -> Actor:
        return Actor("user", self.user.id)

    @property
    def ws(self) -> str:
        return self.workspace.id


def current_user(
    authorization: str | None = Header(default=None),
    session: Session = Depends(get_session),
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise Unauthorized("Missing bearer token")
    token = session.scalar(
        select(ApiToken).where(
            ApiToken.token_hash == hash_token(authorization.removeprefix("Bearer ")),
            ApiToken.revoked_at.is_(None),
        )
    )
    if token is None:
        raise Unauthorized("Invalid or revoked token")
    if token.expires_at is not None and as_utc(token.expires_at) <= utcnow():
        raise Unauthorized("Session expired. Sign in again.")
    token.last_used_at = utcnow()
    session.commit()
    return session.get(User, token.user_id)


def principal(
    workspace: str = Path(pattern=r"^[a-z0-9-]{1,64}$"),
    user: User = Depends(current_user),
    session: Session = Depends(get_session),
) -> Principal:
    ws = session.scalar(select(Workspace).where(Workspace.slug == workspace))
    if ws is None:
        raise NotFound("Workspace not found")
    membership = session.scalar(
        select(Membership).where(Membership.workspace_id == ws.id, Membership.user_id == user.id)
    )
    if membership is None:
        # Same response as a missing workspace to avoid revealing tenant existence.
        raise NotFound("Workspace not found")
    return Principal(user=user, workspace=ws, role=membership.role)


def require(permission: Permission) -> Callable[[Principal], Principal]:
    def _check(p: Principal = Depends(principal)) -> Principal:
        if not has_permission(p.role, permission):
            raise Forbidden(f"Your role ({p.role.title()}) can't {permission_phrase(permission)}. "
                            "An admin can change your role in Team & access.")
        return p

    return _check
