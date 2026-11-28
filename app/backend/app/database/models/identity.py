"""Workspaces, users, memberships and API tokens."""

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin


class Workspace(IdMixin, TimestampMixin, Base):
    __tablename__ = "workspaces"
    slug: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    # Shared bearer secret for Alertmanager and HMAC key for signed webhooks (stored hashed
    # would prevent HMAC verification, so it is stored as given; rotate via API).
    intake_secret: Mapped[str] = mapped_column(String(128))
    required_approvals: Mapped[int] = mapped_column(default=1)
    # What one hour of a user-facing outage costs this business, set by an admin. Turns measured
    # minutes into a labelled money estimate on the leadership view; null shows no money at all.
    hour_cost: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Created through self sign-up ("create a new company"): listed on the sign-up form so
    # teammates can join it. Workspaces made by an admin stay private.
    open_signup: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")


class User(IdMixin, TimestampMixin, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(320), unique=True)
    display_name: Mapped[str] = mapped_column(String(200))
    # Break-glass users authenticate with local tokens only; flagged for audit visibility.
    is_break_glass: Mapped[bool] = mapped_column(Boolean, default=False)
    # Local password (scrypt, see app/security/passwords.py). Null for SSO-only accounts.
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class UserIdentity(IdMixin, TimestampMixin, Base):
    """Link between a user and an external identity provider subject (OIDC `sub`)."""

    __tablename__ = "user_identities"
    __table_args__ = (UniqueConstraint("provider", "subject"),)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    provider: Mapped[str] = mapped_column(String(32))
    subject: Mapped[str] = mapped_column(String(255))
    email: Mapped[str] = mapped_column(String(320))


class OidcLoginState(IdMixin, TimestampMixin, Base):
    """Server-side record of an in-flight OIDC login (state, nonce, PKCE verifier). Single use."""

    __tablename__ = "oidc_login_states"
    state: Mapped[str] = mapped_column(String(64), unique=True)
    provider: Mapped[str] = mapped_column(String(32))
    nonce: Mapped[str] = mapped_column(String(64))
    code_verifier: Mapped[str] = mapped_column(String(128))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Membership(IdMixin, TimestampMixin, Base):
    __tablename__ = "memberships"
    __table_args__ = (UniqueConstraint("user_id", "workspace_id"),)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    role: Mapped[str] = mapped_column(String(32))
    # "manual" (added in Team & access or the CLI) or "directory" (owned by directory sync).
    source: Mapped[str] = mapped_column(String(16), default="manual", server_default="manual")


class ApiToken(IdMixin, TimestampMixin, Base):
    __tablename__ = "api_tokens"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    prefix: Mapped[str] = mapped_column(String(12))
    # "api" tokens are long-lived (CLI-issued); "session" tokens come from interactive sign-in.
    kind: Mapped[str] = mapped_column(String(16), default="api")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
