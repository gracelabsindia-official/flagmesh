"""Interactive sign-in for the UI server: providers, password, OIDC, sign-out, and SSO checks.

These endpoints are called by the Next.js server, never by the browser directly, so session
tokens stay in httpOnly cookies. Responses never reveal whether an email has an account.
"""

from functools import lru_cache

from fastapi import APIRouter, Depends, Header
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, current_user, require
from app.core.config import Settings, get_settings
from app.database.base import get_session
from app.database.models import User
from app.integrations import oidc
from app.schemas.auth import (
    AuthorizeOut,
    CheckLine,
    DemoAccountOut,
    OidcCallbackIn,
    PasswordLoginIn,
    ProviderOut,
    ProvidersOut,
    RegisterIn,
    SessionOut,
    SsoConfigIn,
    SsoConfigOut,
)
from app.security.rbac import Permission
from app.security.tokens import hash_token
from app.services import audit, sso_config
from app.services import auth as auth_service

router = APIRouter(tags=["auth"])


@lru_cache
def get_oidc_client() -> oidc.OidcClient:
    """One client per process so discovery documents and JWKS are cached."""
    return oidc.OidcClient(timeout=get_settings().http_timeout_seconds)


@router.get("/auth/providers", response_model=ProvidersOut)
def list_providers(session: Session = Depends(get_session), s: Settings = Depends(get_settings)):
    return ProvidersOut(
        password=s.password_login_enabled,
        redirect_uri=oidc.redirect_uri(s),
        providers=[ProviderOut(id=p.id, name=p.name, configured=p.configured)
                   for p in sso_config.effective(session, s).values()],
        demo=[DemoAccountOut(**d.model_dump()) for d in s.demo_accounts
              if d.method != "password" or s.password_login_enabled],
        signup_roles=[r.value for r in auth_service.SIGNUP_ROLES]
        if s.self_signup and s.password_login_enabled else [],
    )


@router.get("/auth/companies")
def signup_companies(session: Session = Depends(get_session),
                     s: Settings = Depends(get_settings)) -> list[dict]:
    """Companies created through sign-up that a new account may join (empty when sign-up is off)."""
    return auth_service.signup_companies(session, s)


@router.post("/auth/register", response_model=SessionOut, status_code=201)
def register(body: RegisterIn, session: Session = Depends(get_session),
             s: Settings = Depends(get_settings)):
    return auth_service.register(session, s, body.email, body.display_name, body.password,
                                 body.role, body.company, body.company_name, body.workspace)


@router.post("/auth/login", response_model=SessionOut)
def login(body: PasswordLoginIn, session: Session = Depends(get_session),
          s: Settings = Depends(get_settings)):
    return auth_service.password_login(session, s, body.email, body.password)


@router.post("/auth/oidc/{provider}/authorize", response_model=AuthorizeOut)
def oidc_authorize(provider: str, session: Session = Depends(get_session),
                   s: Settings = Depends(get_settings),
                   client: oidc.OidcClient = Depends(get_oidc_client)):
    return auth_service.start_oidc(session, s, client, provider)


@router.post("/auth/oidc/callback", response_model=SessionOut)
def oidc_callback(body: OidcCallbackIn, session: Session = Depends(get_session),
                  s: Settings = Depends(get_settings),
                  client: oidc.OidcClient = Depends(get_oidc_client)):
    return auth_service.finish_oidc(session, s, client, body.state, body.code)


@router.post("/auth/logout", status_code=204)
def logout(authorization: str | None = Header(default=None),
           session: Session = Depends(get_session)):
    if authorization and authorization.startswith("Bearer "):
        auth_service.logout(session, hash_token(authorization.removeprefix("Bearer ")))


@router.get("/auth/me")
def me(user: User = Depends(current_user), session: Session = Depends(get_session)):
    return {"user": {"id": user.id, "email": user.email, "display_name": user.display_name,
                     "break_glass": user.is_break_glass},
            "workspaces": auth_service.memberships(session, user)}


@router.post("/workspaces/{workspace}/sso/{provider}/check", response_model=list[CheckLine])
def check_sso(provider: str, p: Principal = Depends(require(Permission.WORKSPACE_ADMIN)),
              session: Session = Depends(get_session), s: Settings = Depends(get_settings),
              client: oidc.OidcClient = Depends(get_oidc_client)):
    lines = oidc.check_provider(s, client, provider, sso_config.overrides(session, s))
    audit.record(session, workspace_id=p.ws, actor=p.actor, action="sso.checked",
                 target_type="sso_provider", target_id=provider,
                 details={"result": [ln["status"] for ln in lines]})
    session.commit()
    return lines


@router.get("/workspaces/{workspace}/sso", response_model=list[SsoConfigOut])
def get_sso(p: Principal = Depends(require(Permission.WORKSPACE_ADMIN)),
            session: Session = Depends(get_session), s: Settings = Depends(get_settings)):
    return sso_config.describe(session, s)


@router.put("/workspaces/{workspace}/sso/{provider}", response_model=list[SsoConfigOut])
def put_sso(provider: str, body: SsoConfigIn,
            p: Principal = Depends(require(Permission.WORKSPACE_ADMIN)),
            session: Session = Depends(get_session), s: Settings = Depends(get_settings)):
    sso_config.save(session, s, provider, p.actor.id or "", client_id=body.client_id,
                    client_secret=body.client_secret, tenant_id=body.tenant_id,
                    issuer=body.issuer, hosted_domain=body.hosted_domain,
                    display_name=body.display_name)
    audit.record(session, workspace_id=p.ws, actor=p.actor, action="sso.configured",
                 target_type="sso_provider", target_id=provider,
                 details={"secret_changed": bool(body.client_secret)})
    session.commit()
    return sso_config.describe(session, s)


@router.delete("/workspaces/{workspace}/sso/{provider}", response_model=list[SsoConfigOut])
def delete_sso(provider: str, p: Principal = Depends(require(Permission.WORKSPACE_ADMIN)),
               session: Session = Depends(get_session), s: Settings = Depends(get_settings)):
    if sso_config.remove(session, provider):
        audit.record(session, workspace_id=p.ws, actor=p.actor, action="sso.removed",
                     target_type="sso_provider", target_id=provider, details={})
        session.commit()
    return sso_config.describe(session, s)
