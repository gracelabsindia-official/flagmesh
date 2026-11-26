"""Slack approvals: one connected Slack app per workspace, and the message posted per request.

The bot token and signing secret are encrypted with the server secret key and never returned.
"""

from sqlalchemy import Boolean, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin


class SlackConfig(IdMixin, TimestampMixin, Base):
    __tablename__ = "slack_configs"
    workspace_id: Mapped[str] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), unique=True)
    bot_token_encrypted: Mapped[str] = mapped_column(Text)
    signing_secret_encrypted: Mapped[str] = mapped_column(Text)
    token_hint: Mapped[str] = mapped_column(String(16))
    channel_id: Mapped[str] = mapped_column(String(32))
    team_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_by: Mapped[str] = mapped_column(String(32))


class SlackMessage(IdMixin, TimestampMixin, Base):
    __tablename__ = "slack_messages"
    request_id: Mapped[str] = mapped_column(
        ForeignKey("action_requests.id", ondelete="CASCADE"), unique=True)
    channel_id: Mapped[str] = mapped_column(String(32))
    ts: Mapped[str] = mapped_column(String(32))
