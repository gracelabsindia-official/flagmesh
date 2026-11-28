"""Runtime configuration, read from environment variables prefixed with FLAGMESH_."""

from functools import lru_cache
from typing import Literal, Self

from pydantic import BaseModel, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class DemoAccount(BaseModel):
    """A sign-in shown on the login page of a demo instance. Never set this in production.

    "password" and the SSO methods need email and password (for SSO: a test user at the
    identity provider); "token" needs workspace and token.
    """

    method: Literal["password", "token", "microsoft", "google", "oidc"] = "password"
    label: str = Field(min_length=1, max_length=60)
    # One short line under the label, e.g. "Proposes changes".
    note: str = Field(default="", max_length=120)
    email: str = Field(default="", max_length=320)
    password: str = Field(default="", max_length=256)
    workspace: str = Field(default="", max_length=64)
    token: str = Field(default="", max_length=256)

    @model_validator(mode="after")
    def _complete(self) -> Self:
        need = ("workspace", "token") if self.method == "token" else ("email", "password")
        missing = [f for f in need if not getattr(self, f)]
        if missing:
            raise ValueError(
                f"demo account {self.label!r} ({self.method}) needs {', '.join(missing)}")
        return self


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="FLAGMESH_", env_file=".env", extra="ignore")

    environment: str = "development"
    database_url: str = "postgresql+psycopg://flagmesh:flagmesh@localhost:5432/flagmesh"

    @field_validator("database_url")
    @classmethod
    def _psycopg_driver(cls, url: str) -> str:
        """Hosts such as Railway hand out postgresql:// URLs; SQLAlchemy needs psycopg named."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url

    # Flagsmith Management API. The key never leaves the server process.
    flagsmith_api_url: str = "https://api.flagsmith.com/api/v1"
    flagsmith_api_key: SecretStr | None = None
    # Where people open Flagsmith in a browser, for "Open in Flagsmith" links. Empty: worked out
    # from the API URL (Flagsmith SaaS -> app.flagsmith.com; self-hosted -> same host).
    flagsmith_ui_url: str = ""
    # Optional: Cloudflare Radar outage annotations in the outage radar (free token).
    cloudflare_radar_token: SecretStr | None = None
    # Optional Flagsmith Feature Health webhook URL (copied from Project Settings > Feature Health).
    flagsmith_feature_health_url: SecretStr | None = None
    http_timeout_seconds: float = 10.0
    # Status watch: a vendor's public incident about a registered service opens an incident
    # (services/status_watch.py). Polled by the worker; minimum vendor impact that opens one.
    status_watch_enabled: bool = True
    status_watch_seconds: int = Field(default=120, ge=30)
    status_watch_min_impact: str = Field(default="minor", pattern="^(none|minor|major|critical)$")

    # Email for alerts and shared reports (services/alerts.py). Empty host: email is off and the
    # UI says so. The compose stack points this at a local Mailpit inbox (localhost:8025).
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: SecretStr | None = None
    smtp_starttls: bool = False
    smtp_from: str = "FlagMesh <alerts@flagmesh.local>"
    # How often the worker sends pending alerts.
    alerts_seconds: int = Field(default=15, ge=5)

    # Blast-radius and execution guards (see decisions/ARCHITECTURE.md section 6).
    max_items_per_request: int = Field(default=25, ge=1, le=200)
    max_traversal_depth: int = Field(default=6, ge=1, le=20)
    stale_edge_days: int = Field(default=90, ge=1)
    webhook_tolerance_seconds: int = Field(default=300, ge=30)

    # Encrypts secrets stored in the database (assistant API keys). Generate with
    # python -c "import secrets; print(secrets.token_urlsafe(48))". Rotating it invalidates them.
    secret_key: SecretStr | None = None

    cors_origins: list[str] = ["http://localhost:3000"]

    # Public URL of the FlagMesh UI. OIDC redirect URIs are derived from it, never from requests.
    public_url: str = "http://localhost:3000"
    # Base URL Slack posts button clicks to, when only that endpoint is public (for example a
    # tunnel to an internal FlagMesh). Empty uses public_url. Links in messages keep public_url.
    slack_public_url: str | None = None
    session_hours: int = Field(default=12, ge=1, le=168)
    password_login_enabled: bool = True
    max_failed_logins: int = Field(default=5, ge=1)
    lockout_minutes: int = Field(default=15, ge=1)
    # Demo instances only: accounts printed on the login page so testers can sign in.
    # JSON list of DemoAccount objects (see above). Empty (the default) hides the link.
    demo_accounts: list[DemoAccount] = []
    # Anyone may create an account: either a new company (a new workspace they own) or a seat
    # in a company created that way, as engineer, incident commander or leadership, never admin.
    self_signup: bool = False
    # Comma-separated workspace slugs nobody can change (the public demo). Reads work; every
    # write through the API is refused, and sign-up never offers them.
    read_only_workspaces: str = ""
    # Shared Slack invite link shown to members who are not in the workspace's Slack yet.
    slack_invite_url: str | None = None

    # Microsoft Entra ID (single tenant). Redirect URI: {public_url}/auth/sso/callback
    oidc_microsoft_tenant_id: str | None = None
    oidc_microsoft_client_id: str | None = None
    oidc_microsoft_client_secret: SecretStr | None = None
    # Google Workspace / Google accounts. Optionally restrict to a hosted domain (hd claim).
    oidc_google_client_id: str | None = None
    oidc_google_client_secret: SecretStr | None = None
    oidc_google_hosted_domain: str | None = None
    # Any standards-compliant OIDC provider (Okta, Auth0, Authentik, ...).
    oidc_generic_name: str = "Single sign-on"
    oidc_generic_issuer: str | None = None
    oidc_generic_client_id: str | None = None
    oidc_generic_client_secret: SecretStr | None = None
    # SSO users must already exist (invited via CLI) unless their email domain is listed here,
    # in which case they are added to sso_default_workspace with sso_default_role.
    sso_allowed_domains: list[str] = []
    sso_default_workspace: str | None = None
    sso_default_role: str = "leadership"

    def is_read_only(self, slug: str) -> bool:
        return slug in {x.strip() for x in self.read_only_workspaces.split(",") if x.strip()}


@lru_cache
def get_settings() -> Settings:
    return Settings()
