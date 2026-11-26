"""Company directory sync: people and groups from Microsoft Entra ID, Okta or any SCIM 2.0
identity provider (pushed to us), or Google Workspace (pulled through the Admin SDK).

Groups carry the FlagMesh role their members get. A person's role is the highest role among
their mapped groups, else the directory's default role, else no access.
"""

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin


class Directory(IdMixin, TimestampMixin, Base):
    __tablename__ = "directories"
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"),
                                              unique=True)
    # entra | okta | scim (any other SCIM 2.0 client) | google
    provider: Mapped[str] = mapped_column(String(16))
    # SCIM bearer token, stored as SHA-256 like API tokens. Null for Google.
    scim_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    scim_token_prefix: Mapped[str | None] = mapped_column(String(12), nullable=True)
    # Google: service account key, admin to impersonate and groups, encrypted (secrets_box).
    google_config_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    google_client_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    # Role for people in no mapped group. Null: they get no access (recommended).
    default_role: Mapped[str | None] = mapped_column(String(32), nullable=True)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_sync_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    last_sync_detail: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by: Mapped[str] = mapped_column(String(32))


class DirectoryUser(IdMixin, TimestampMixin, Base):
    """A person as the identity provider knows them. `id` is the SCIM resource id we hand out."""

    __tablename__ = "directory_users"
    __table_args__ = (UniqueConstraint("workspace_id", "user_name", name="uq_dir_user_name"),)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    external_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    user_name: Mapped[str] = mapped_column(String(320))
    email: Mapped[str] = mapped_column(String(320))
    display_name: Mapped[str] = mapped_column(String(200))
    given_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    family_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class DirectoryGroup(IdMixin, TimestampMixin, Base):
    __tablename__ = "directory_groups"
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    external_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    display_name: Mapped[str] = mapped_column(String(255))
    # The FlagMesh role this group grants. Null: the group is synced but grants nothing.
    role: Mapped[str | None] = mapped_column(String(32), nullable=True)


class DirectoryGroupMember(Base):
    __tablename__ = "directory_group_members"
    group_id: Mapped[str] = mapped_column(ForeignKey("directory_groups.id", ondelete="CASCADE"),
                                          primary_key=True)
    directory_user_id: Mapped[str] = mapped_column(
        ForeignKey("directory_users.id", ondelete="CASCADE"), primary_key=True)
