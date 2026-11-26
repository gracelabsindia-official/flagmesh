"""Workspace members: the team directory, adding people, changing roles, removing them.

Admins manage members from the UI (Team & access). Every change is audited. Secrets (a
temporary password or a break-glass token) are returned once and only their hash is stored.
"""

import secrets
from typing import Literal

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import AppError, Conflict, Forbidden, NotFound
from app.database.models import ApiToken, Membership, User, UserIdentity
from app.domain.enums import Role
from app.security.passwords import hash_password
from app.security.rbac import Permission, permissions_for
from app.security.tokens import display_prefix, generate_token, hash_token
from app.services import audit
from app.services import directory as dirsvc
from app.services.audit import Actor

SignIn = Literal["password", "sso", "token"]
ROLE_ORDER = {Role.ADMIN: 0, Role.COMMANDER: 1, Role.ENGINEER: 2, Role.LEADERSHIP: 3}


def _sign_in_methods(session: Session, user: User) -> list[str]:
    methods = [f"sso:{p}" for p in session.scalars(
        select(UserIdentity.provider).where(UserIdentity.user_id == user.id))]
    if user.password_hash:
        methods.insert(0, "password")
    if user.is_break_glass:
        methods.append("token")
    return methods


def _out(session: Session, user: User, m: Membership, me: User, admin: bool) -> dict:
    row = {"id": user.id, "display_name": user.display_name, "role": Role(m.role).value,
           "break_glass": user.is_break_glass, "you": user.id == me.id}
    if admin or user.id == me.id:  # other roles see names and roles, not contact details
        row |= {"email": user.email, "source": m.source or "manual",
                "added_at": m.created_at.isoformat() if m.created_at else None}
    if admin:  # how someone signs in and when they last did are for admins only
        row["sign_in"] = _sign_in_methods(session, user)
        row["last_login_at"] = user.last_login_at.isoformat() if user.last_login_at else None
    return row


def directory(session: Session, ws_id: str, me: User, admin: bool) -> list[dict]:
    rows = session.execute(select(User, Membership).join(Membership, Membership.user_id == User.id)
                           .where(Membership.workspace_id == ws_id)).all()
    rows.sort(key=lambda r: (ROLE_ORDER.get(Role(r[1].role), 9), r[0].display_name.lower()))
    return [_out(session, u, m, me, admin) for u, m in rows]


def _membership(session: Session, ws_id: str, user_id: str) -> tuple[User, Membership]:
    m = session.scalar(select(Membership).where(Membership.workspace_id == ws_id,
                                                Membership.user_id == user_id))
    user = session.get(User, user_id) if m else None
    if m is None or user is None:
        raise NotFound("That person is not in this workspace")
    return user, m


def _not_self(actor: User, user: User, what: str) -> None:
    if actor.id == user.id:
        raise Conflict(f"You can't {what} yourself. Ask another admin.")


def _not_synced(session: Session, ws_id: str, m: Membership, what: str) -> None:
    """People from the company directory are managed there; FlagMesh would only be overwritten."""
    if m.source == "directory":
        d = dirsvc.for_workspace(session, ws_id)
        where = dirsvc.PROVIDERS[d.provider] if d else "your company directory"
        raise Conflict(f"Their {what} comes from {where}. Change it there, or change the role of "
                       "their group under Team & access, Directory.")


def _temp_password() -> str:
    return secrets.token_urlsafe(12)  # 16 characters, above the 12-character minimum


def add(session: Session, ws_id: str, actor: User, email: str, display_name: str | None,
        role: Role, sign_in: SignIn) -> dict:
    email = email.strip().lower()
    user = session.scalar(select(User).where(User.email == email))
    secret: dict | None = None
    existing = user is not None
    if user is not None:
        if session.scalar(select(Membership).where(Membership.workspace_id == ws_id,
                                                   Membership.user_id == user.id)):
            raise Conflict(f"{user.display_name} is already in this workspace")
        if user.is_break_glass:
            role = Role.COMMANDER
    else:
        name = (display_name or "").strip() or email.split("@")[0]
        user = User(email=email, display_name=name, is_break_glass=sign_in == "token")
        if sign_in == "token":
            role = Role.COMMANDER  # break-glass is limited to incident command
        session.add(user)
        session.flush()
        if sign_in == "password":
            value = _temp_password()
            user.password_hash = hash_password(value)
            secret = {"kind": "password", "value": value}
        elif sign_in == "token":
            value = generate_token()
            session.add(ApiToken(user_id=user.id, name="break-glass", token_hash=hash_token(value),
                                 prefix=display_prefix(value)))
            secret = {"kind": "token", "value": value}
    m = Membership(user_id=user.id, workspace_id=ws_id, role=role)
    session.add(m)
    audit.record(session, workspace_id=ws_id, actor=Actor("user", actor.id), action="member.added",
                 target_type="user", target_id=user.id,
                 details={"role": role.value, "sign_in": None if existing else sign_in,
                          "existing_account": existing})
    session.commit()
    return {"member": _out(session, user, m, actor, True), "secret": secret,
            "existing_account": existing}


def change_role(session: Session, ws_id: str, actor: User, user_id: str, role: Role) -> dict:
    user, m = _membership(session, ws_id, user_id)
    _not_self(actor, user, "change the role of")
    _not_synced(session, ws_id, m, "role")
    if user.is_break_glass and role != Role.COMMANDER:
        raise AppError("Break-glass accounts stay Responders: they exist for incident command only")
    before = Role(m.role)
    if before != role:
        m.role = role
        audit.record(session, workspace_id=ws_id, actor=Actor("user", actor.id),
                     action="member.role_changed", target_type="user", target_id=user.id,
                     details={"from": before.value, "to": role.value})
        session.commit()
    return _out(session, user, m, actor, True)


def remove(session: Session, ws_id: str, actor: User, user_id: str) -> None:
    user, m = _membership(session, ws_id, user_id)
    _not_self(actor, user, "remove")
    _not_synced(session, ws_id, m, "access")
    session.delete(m)
    session.flush()
    if not session.scalar(select(Membership.id).where(Membership.user_id == user.id)):
        # No workspace left: nothing they hold should still sign in.
        session.execute(update(ApiToken).where(ApiToken.user_id == user.id,
                                               ApiToken.revoked_at.is_(None))
                        .values(revoked_at=utcnow()))
    audit.record(session, workspace_id=ws_id, actor=Actor("user", actor.id),
                 action="member.removed", target_type="user", target_id=user.id,
                 details={"role": Role(m.role).value})
    session.commit()


def reset_password(session: Session, ws_id: str, actor: User, user_id: str) -> dict:
    user, m = _membership(session, ws_id, user_id)
    _not_self(actor, user, "reset the password of")
    _not_synced(session, ws_id, m, "sign-in")
    if user.is_break_glass:
        raise AppError("Break-glass accounts sign in with a token, not a password")
    # An admin here must not take over an account that another workspace also relies on.
    theirs = session.scalars(select(Membership.workspace_id).where(Membership.user_id == user.id))
    mine = {w for w, r in session.execute(select(Membership.workspace_id, Membership.role)
                                          .where(Membership.user_id == actor.id))
            if Permission.WORKSPACE_ADMIN in permissions_for(r)}
    if any(w not in mine for w in theirs):
        raise Forbidden(f"{user.display_name} also belongs to a workspace you don't run, "
                        "so only the server operator can reset their password")
    value = _temp_password()
    user.password_hash = hash_password(value)
    user.failed_logins, user.locked_until = 0, None
    session.execute(update(ApiToken).where(ApiToken.user_id == user.id, ApiToken.kind == "session",
                                           ApiToken.revoked_at.is_(None))
                    .values(revoked_at=utcnow()))
    audit.record(session, workspace_id=ws_id, actor=Actor("user", actor.id),
                 action="auth.password_reset", target_type="user", target_id=user.id, details={})
    session.commit()
    return {"kind": "password", "value": value}
