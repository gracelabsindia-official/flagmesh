"""Team requests: anyone in the workspace asks for something (a backup, a dependency, access, a
review) and the role that owns that kind of work picks it up. Every change is audited."""

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin


class TeamRequest(IdMixin, TimestampMixin, Base):
    __tablename__ = "team_requests"
    __table_args__ = (Index("ix_team_requests_ws_status", "workspace_id", "status"),)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(24))
    title: Mapped[str] = mapped_column(String(200))
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    priority: Mapped[str] = mapped_column(String(12), default="normal")
    status: Mapped[str] = mapped_column(String(16), default="open")
    owner_role: Mapped[str] = mapped_column(String(32))
    created_by: Mapped[str] = mapped_column(String(32))
    assignee_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    incident_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    subject: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # What it is about when picked from a list (service | feature | incident) and the preset
    # question picked from the dropdown, or "custom".
    subject_type: Mapped[str | None] = mapped_column(String(16), nullable=True)
    subject_key: Mapped[str | None] = mapped_column(String(120), nullable=True)
    topic: Mapped[str | None] = mapped_column(String(40), nullable=True)
    resolution: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
