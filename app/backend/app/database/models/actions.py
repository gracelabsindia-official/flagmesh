"""Action requests (mitigation/recovery), their items and approvals."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin
from app.domain.enums import ItemResult, RequestStatus


class ActionRequest(IdMixin, TimestampMixin, Base):
    __tablename__ = "action_requests"
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    incident_id: Mapped[str] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(24), default=RequestStatus.PROPOSED)
    reason: Mapped[str] = mapped_column(Text)
    requested_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    required_approvals: Mapped[int] = mapped_column(default=1)
    dry_run: Mapped[bool] = mapped_column(Boolean, default=False)
    # For recovery requests: the mitigation being reversed.
    reverses_request_id: Mapped[str | None] = mapped_column(
        ForeignKey("action_requests.id"), nullable=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    failure_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class ActionItem(IdMixin, TimestampMixin, Base):
    __tablename__ = "action_items"
    request_id: Mapped[str] = mapped_column(
        ForeignKey("action_requests.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column()
    feature_id: Mapped[str] = mapped_column(ForeignKey("features.id"))
    fallback_action_id: Mapped[str | None] = mapped_column(
        ForeignKey("fallback_actions.id", ondelete="SET NULL"), nullable=True
    )
    environment_key: Mapped[str] = mapped_column(String(100))
    flagsmith_feature_name: Mapped[str] = mapped_column(String(200))
    flagsmith_feature_state_id: Mapped[int | None] = mapped_column(nullable=True)
    # {"enabled": bool, "value": Any} captured at proposal time and re-checked before writing.
    prior_state: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    target_state: Mapped[dict[str, Any]] = mapped_column(JSON)
    expected_behavior: Mapped[str] = mapped_column(Text, default="")
    result: Mapped[str] = mapped_column(String(16), default=ItemResult.PENDING)
    observed_state: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)


class Approval(IdMixin, TimestampMixin, Base):
    __tablename__ = "approvals"
    __table_args__ = (UniqueConstraint("request_id", "user_id"),)
    request_id: Mapped[str] = mapped_column(ForeignKey("action_requests.id", ondelete="CASCADE"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    decision: Mapped[str] = mapped_column(String(16))
    comment: Mapped[str] = mapped_column(Text, default="")
