"""Interactive sign-in: email + password and OIDC single sign-on. Both end in a session token
(an ApiToken with kind="session" and an expiry), returned to the UI server only."""

import secrets
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import as_utc, utcnow
from app.core.config import Settings
from app.core.errors import AppError, Conflict, Forbidden, NotFound, Unauthorized
from app.database.models import (
    ApiToken,
    AuditEvent,
    Membership,
    OidcLoginState,
    User,
    UserIdentity,
    Workspace,
)
from app.domain.enums import Role
from app.integrations import oidc
from app.security.passwords import hash_password, verify_password
from app.security.tokens import display_prefix, generate_token, hash_token
from app.services import audit, sso_config
from app.services.audit import Actor

GENERIC_LOGIN_ERROR = "Email or password is incorrect"
STATE_TTL = timedelta(minutes=10)


class AccountLocked(AppError):
    status_code = 429
    code = "account_locked"


def memberships(session: Session, user: User) -> list[dict]:
    rows = session.execute(
        select(Workspace.slug, Workspace.name, Membership.role)
        .join(Membership, Membership.workspace_id == Workspace.id)
        .where(Membership.user_id == user.id).order_by(Workspace.name)
    ).all()
    return [{"slug": s, "name": n, "role": r} for s, n, r in rows]


def _issue_session(session: Session, s: Settings, user: User, method: str) -> dict:
    token = generate_token()
    expires = utcnow() + timedelta(hours=s.session_hours)
    session.add(ApiToken(user_id=user.id, name=f"session:{method}", token_hash=hash_token(token),
                         prefix=display_prefix(token), kind="session", expires_at=expires))
    user.failed_logins, user.locked_until, user.last_login_at = 0, None, utcnow()
    ws_list = memberships(session, user)
    slugs = [w["slug"] for w in ws_list]
    for ws in session.scalars(select(Workspace).where(Workspace.slug.in_(slugs))):
        audit.record(session, workspace_id=ws.id, actor=Actor("user", user.id),
                     action="auth.signed_in", target_type="user", target_id=user.id,
                     details={"method": method})
    session.commit()
    return {"token": token, "expires_at": expires.isoformat(),
            "user": {"id": user.id, "email": user.email, "display_name": user.display_name},
            "workspaces": ws_list}


def password_login(session: Session, s: Settings, email: str, password: str) -> dict:
    if not s.password_login_enabled:
        raise AppError("Password sign-in is disabled on this server; use single sign-on")
    user = session.scalar(select(User).where(User.email == email.strip().lower()))
    if user and user.locked_until and as_utc(user.locked_until) > utcnow():
        raise AccountLocked("Too many failed attempts. Try again later or use single sign-on.")
    if not verify_password(password, user.password_hash if user else None) or user is None:
        if user is not None:
            user.failed_logins += 1
            if user.failed_logins >= s.max_failed_logins:
                user.locked_until = utcnow() + timedelta(minutes=s.lockout_minutes)
            session.commit()
        raise Unauthorized(GENERIC_LOGIN_ERROR)
    return _issue_session(session, s, user, "password")


SIGNUP_ROLES = (Role.ENGINEER, Role.COMMANDER, Role.LEADERSHIP)
SIGNUPS_PER_HOUR = 30


def register(session: Session, s: Settings, email: str, display_name: str, password: str,
             role: str) -> dict:
    """Self sign-up on a demo instance: a new account in one workspace, never as admin."""
    slug = s.self_signup_workspace
    ws = session.scalar(select(Workspace).where(Workspace.slug == slug)) if slug else None
    if ws is None:
        raise NotFound("Sign-up is not open on this server")
    if not s.password_login_enabled:
        raise AppError("Password sign-in is disabled on this server; use single sign-on")
    picked = Role(role)
    if picked not in SIGNUP_ROLES:
        raise Forbidden("Pick engineer, incident commander or leadership")
    since = utcnow() - timedelta(hours=1)
    recent = session.scalar(select(func.count(AuditEvent.seq)).where(
        AuditEvent.workspace_id == ws.id, AuditEvent.action == "member.self_registered",
        AuditEvent.at >= since)) or 0
    if recent >= SIGNUPS_PER_HOUR:
        raise AccountLocked("Too many new accounts right now. Try again in an hour.")
    email = email.strip().lower()
    if session.scalar(select(User).where(User.email == email)):
        raise Conflict("An account with this email already exists. Sign in instead.")
    user = User(email=email, display_name=display_name.strip()[:80] or email.split("@")[0],
                password_hash=hash_password(password))
    session.add(user)
    session.flush()
    session.add(Membership(user_id=user.id, workspace_id=ws.id, role=picked))
    audit.record(session, workspace_id=ws.id, actor=Actor("user", user.id),
                 action="member.self_registered", target_type="user", target_id=user.id,
                 details={"role": picked.value})
    return _issue_session(session, s, user, "password")


def start_oidc(session: Session, s: Settings, client: oidc.OidcClient, provider_id: str) -> dict:
    p = oidc.get_provider(s, provider_id, sso_config.overrides(session, s))
    state, nonce = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    verifier, challenge = oidc.pkce_pair()
    url = client.authorization_url(p, oidc.redirect_uri(s),
                                   state, nonce, challenge)
    session.add(OidcLoginState(state=state, provider=p.id, nonce=nonce, code_verifier=verifier,
                               expires_at=utcnow() + STATE_TTL))
    session.commit()
    return {"authorization_url": url, "state": state}


def _resolve_user(session: Session, s: Settings, provider: str, subject: str, email: str,
                  name: str) -> User:
    link = session.scalar(select(UserIdentity).where(UserIdentity.provider == provider,
                                                     UserIdentity.subject == subject))
    if link:
        return session.get(User, link.user_id)
    user = session.scalar(select(User).where(User.email == email))
    domain = email.rsplit("@", 1)[1]
    if user is None:
        allowed = [d.lower() for d in s.sso_allowed_domains]
        ws = (session.scalar(select(Workspace).where(Workspace.slug == s.sso_default_workspace))
              if s.sso_default_workspace else None)
        if domain not in allowed or ws is None:
            raise Unauthorized(
                f"No FlagMesh account for {email}. Ask a workspace owner to invite you.")
        user = User(email=email, display_name=name)
        session.add(user)
        session.flush()
        session.add(Membership(user_id=user.id, workspace_id=ws.id, role=Role(s.sso_default_role)))
        audit.record(session, workspace_id=ws.id, actor=Actor.system(), action="member.added",
                     target_type="user", target_id=user.id,
                     details={"role": s.sso_default_role, "via": f"sso:{provider}"})
    if user.is_break_glass:
        raise Unauthorized("Break-glass accounts cannot use single sign-on")
    session.add(UserIdentity(user_id=user.id, provider=provider, subject=subject, email=email))
    session.flush()
    return user


def finish_oidc(session: Session, s: Settings, client: oidc.OidcClient, state: str,
                code: str) -> dict:
    row = session.scalar(select(OidcLoginState).where(OidcLoginState.state == state))
    if row is None or row.used_at is not None or as_utc(row.expires_at) < utcnow():
        raise Unauthorized("This sign-in link has expired. Start again.")
    row.used_at = utcnow()
    session.commit()
    p = oidc.get_provider(s, row.provider, sso_config.overrides(session, s))
    redirect_uri = oidc.redirect_uri(s)
    id_token = client.exchange_code(p, code, redirect_uri, row.code_verifier)
    claims = client.verify_id_token(p, id_token, row.nonce)
    subject, email, name = oidc.identity_from_claims(p, claims)
    user = _resolve_user(session, s, p.id, subject, email, name)
    return _issue_session(session, s, user, f"sso:{p.id}")


def logout(session: Session, token_hash: str) -> None:
    token = session.scalar(select(ApiToken).where(ApiToken.token_hash == token_hash))
    if token and token.kind == "session" and token.revoked_at is None:
        token.revoked_at = utcnow()
        session.commit()
