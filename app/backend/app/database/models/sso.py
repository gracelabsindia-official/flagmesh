"""Sign-in provider settings saved from the UI. Deployment-wide; the client secret is encrypted.

A saved row overrides the matching FLAGMESH_OIDC_* environment settings, so an administrator
can connect an identity provider without editing server configuration or restarting.
"""

from sqlalchemy import Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin


class SsoProviderConfig(IdMixin, TimestampMixin, Base):
    __tablename__ = "sso_provider_configs"
    provider: Mapped[str] = mapped_column(String(32), unique=True)  # microsoft | google | oidc
    display_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    tenant_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    issuer: Mapped[str | None] = mapped_column(String(500), nullable=True)
    client_id: Mapped[str] = mapped_column(String(255))
    client_secret_encrypted: Mapped[str] = mapped_column(Text)
    secret_hint: Mapped[str] = mapped_column(String(16))
    hosted_domain: Mapped[str | None] = mapped_column(String(255), nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_by: Mapped[str] = mapped_column(String(32))
