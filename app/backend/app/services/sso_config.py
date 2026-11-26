"""Sign-in providers saved from Settings. Secrets are encrypted; reads are always masked."""

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.database.models import SsoProviderConfig
from app.integrations import oidc
from app.security import secrets_box

PROVIDERS = ("microsoft", "google", "oidc")
_TENANT = re.compile(r"^[A-Za-z0-9.-]{3,120}$")
_DOMAIN = re.compile(r"^[a-z0-9.-]+\.[a-z]{2,}$")


def _rows(session: Session) -> list[SsoProviderConfig]:
    return list(session.scalars(select(SsoProviderConfig)))


def overrides(session: Session, s: Settings) -> dict[str, dict]:
    """Saved, enabled providers in the shape ``oidc.providers`` expects (secret decrypted)."""
    out: dict[str, dict] = {}
    for r in _rows(session):
        if not r.enabled:
            continue
        out[r.provider] = {"display_name": r.display_name, "tenant_id": r.tenant_id,
                           "issuer": r.issuer, "client_id": r.client_id,
                           "client_secret": secrets_box.decrypt(s, r.client_secret_encrypted),
                           "hosted_domain": r.hosted_domain}
    return out


def effective(session: Session, s: Settings) -> dict[str, oidc.Provider]:
    return oidc.providers(s, overrides(session, s))


def describe(session: Session, s: Settings) -> list[dict]:
    """What the Settings page shows: per provider, where it comes from and masked values."""
    saved = {r.provider: r for r in _rows(session)}
    env = oidc.providers(s)
    out = []
    for pid in PROVIDERS:
        r = saved.get(pid)
        e = env[pid]
        out.append({
            "id": pid,
            "name": (r.display_name if r and r.display_name else e.name),
            "source": "settings" if r and r.enabled else ("environment" if e.configured else None),
            "connected": bool(r and r.enabled) or e.configured,
            "display_name": r.display_name if r else None,
            "tenant_id": r.tenant_id if r else None,
            "issuer": r.issuer if r else None,
            "client_id": r.client_id if r else None,
            "hosted_domain": r.hosted_domain if r else None,
            "secret_hint": r.secret_hint if r else None,
            "updated_at": r.updated_at if r else None,
        })
    return out


def save(session: Session, s: Settings, provider: str, user_id: str, *, client_id: str,
         client_secret: str | None, tenant_id: str | None = None, issuer: str | None = None,
         hosted_domain: str | None = None, display_name: str | None = None) -> SsoProviderConfig:
    if provider not in PROVIDERS:
        raise AppError(f"Unknown sign-in provider '{provider}'")
    client_id = client_id.strip()
    if not client_id:
        raise AppError("A client ID is required")
    if provider == "microsoft" and not (tenant_id and _TENANT.match(tenant_id.strip())):
        raise AppError("Enter the directory (tenant) ID from Microsoft Entra ID")
    if provider == "oidc":
        if not issuer or not issuer.strip().startswith(("https://", "http://localhost",
                                                         "http://127.0.0.1")):
            raise AppError("The issuer URL must use HTTPS, "
                           "e.g. https://auth.example.com/realms/main")
    if hosted_domain and not _DOMAIN.match(hosted_domain.strip().lower()):
        raise AppError("Enter a domain like example.com")
    row = session.scalar(select(SsoProviderConfig).where(SsoProviderConfig.provider == provider))
    if row is None and not client_secret:
        raise AppError("A client secret is required")
    if row is None:
        row = SsoProviderConfig(provider=provider)
        session.add(row)
    if client_secret:
        row.client_secret_encrypted = secrets_box.encrypt(s, client_secret.strip())
        row.secret_hint = f"…{client_secret.strip()[-4:]}" if len(client_secret) >= 12 else "set"
    row.client_id = client_id
    row.tenant_id = tenant_id.strip() if provider == "microsoft" and tenant_id else None
    row.issuer = issuer.strip().rstrip("/") if provider == "oidc" and issuer else None
    row.hosted_domain = (hosted_domain.strip().lower()
                         if provider == "google" and hosted_domain else None)
    name = display_name.strip()[:80] if provider == "oidc" and display_name else ""
    row.display_name = name or None
    row.enabled, row.updated_by = True, user_id
    session.flush()
    return row


def remove(session: Session, provider: str) -> bool:
    row = session.scalar(select(SsoProviderConfig).where(SsoProviderConfig.provider == provider))
    if row is None:
        return False
    session.delete(row)
    session.flush()
    return True
