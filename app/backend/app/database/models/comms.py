"""Alerts people subscribe to, what was delivered, and shareable reports.

A subscription belongs to one person: they choose a channel (Slack, email or Microsoft Teams),
where it goes and which events. Teams webhook URLs are encrypted with the server secret key and
never returned. Reports are frozen snapshots: a shared link shows exactly what was generated.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin


class AlertSubscription(IdMixin, TimestampMixin, Base):
    __tablename__ = "alert_subscriptions"
    workspace_id: Mapped[str] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(32))
    channel: Mapped[str] = mapped_column(String(16))  # slack | email | teams
    target: Mapped[str] = mapped_column(Text)  # email, Slack "me"/channel id, encrypted Teams URL
    target_hint: Mapped[str] = mapped_column(String(120))
    events: Mapped[list[str]] = mapped_column(JSON, default=list)
    min_severity: Mapped[str] = mapped_column(String(12), default="high")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # Last activity-log event looked at, so events that don't match are not re-read.
    cursor_seq: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"),
                                            default=0)


class AlertDelivery(IdMixin, Base):
    __tablename__ = "alert_deliveries"
    __table_args__ = (UniqueConstraint("subscription_id", "audit_seq"),)
    subscription_id: Mapped[str] = mapped_column(
        ForeignKey("alert_subscriptions.id", ondelete="CASCADE"), index=True)
    audit_seq: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"))
    event: Mapped[str] = mapped_column(String(40))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ok: Mapped[bool] = mapped_column(Boolean)
    summary: Mapped[str] = mapped_column(String(300))
    error: Mapped[str | None] = mapped_column(String(300), nullable=True)


class Report(IdMixin, TimestampMixin, Base):
    __tablename__ = "reports"
    __table_args__ = (Index("ix_reports_ws_created", "workspace_id", "created_at"),)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    template: Mapped[str] = mapped_column(String(24))
    title: Mapped[str] = mapped_column(String(200))
    params: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_by: Mapped[str] = mapped_column(String(32))
    share_token: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True)
    share_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True)
    views: Mapped[int] = mapped_column(Integer, default=0)
