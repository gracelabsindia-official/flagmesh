"""Per-workspace AI provider settings for the in-app assistant. The API key is encrypted."""

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin


class AssistantConfig(IdMixin, TimestampMixin, Base):
    __tablename__ = "assistant_configs"
    workspace_id: Mapped[str] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), unique=True)
    provider: Mapped[str] = mapped_column(String(32))  # anthropic | openai_compatible
    model: Mapped[str] = mapped_column(String(120))
    base_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    api_key_encrypted: Mapped[str] = mapped_column(Text)
    key_hint: Mapped[str] = mapped_column(String(16))
    updated_by: Mapped[str] = mapped_column(String(32))
