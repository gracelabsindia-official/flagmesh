"""API schemas for interactive sign-in."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class PasswordLoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=256)


class OidcCallbackIn(BaseModel):
    state: str = Field(min_length=16, max_length=128)
    code: str = Field(min_length=1, max_length=4096)


class ProviderOut(BaseModel):
    id: str
    name: str
    configured: bool


class DemoAccountOut(BaseModel):
    method: str
    label: str
    note: str = ""
    email: str = ""
    password: str = ""
    workspace: str = ""
    token: str = ""


class ProvidersOut(BaseModel):
    password: bool
    redirect_uri: str
    providers: list[ProviderOut]
    # Only filled on demo instances (FLAGMESH_DEMO_ACCOUNTS).
    demo: list[DemoAccountOut] = []
    # Self sign-up (FLAGMESH_SELF_SIGNUP): the roles a new account may pick when joining a
    # company; creating a new company makes you its admin.
    signup_roles: list[str] = []


class RegisterIn(BaseModel):
    email: str = Field(min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    display_name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=12, max_length=256)
    role: Literal["engineer", "commander", "leadership"] = "engineer"
    company: Literal["new", "join"] = "join"
    company_name: str = Field(default="", max_length=120)
    workspace: str = Field(default="", max_length=64)


class SessionOut(BaseModel):
    token: str
    expires_at: str
    user: dict
    workspaces: list[dict]


class AuthorizeOut(BaseModel):
    authorization_url: str
    state: str


class CheckLine(BaseModel):
    id: str
    status: str
    message: str


class SsoConfigIn(BaseModel):
    client_id: str = Field(min_length=1, max_length=255)
    client_secret: str | None = Field(default=None, max_length=1000)
    tenant_id: str | None = Field(default=None, max_length=120)
    issuer: str | None = Field(default=None, max_length=500)
    hosted_domain: str | None = Field(default=None, max_length=255)
    display_name: str | None = Field(default=None, max_length=80)


class SsoConfigOut(BaseModel):
    id: str
    name: str
    source: str | None
    connected: bool
    display_name: str | None
    tenant_id: str | None
    issuer: str | None
    client_id: str | None
    hosted_domain: str | None
    secret_hint: str | None
    updated_at: datetime | None
