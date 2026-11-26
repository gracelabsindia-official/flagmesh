"""directory sync: SCIM 2.0 and Google Workspace people, groups and group roles

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-20 19:30:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def _stamps() -> list[sa.Column]:
    return [sa.Column("id", sa.String(32), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False)]


def _workspace() -> sa.Column:
    return sa.Column("workspace_id", sa.String(32),
                     sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)


def upgrade() -> None:
    op.add_column("memberships", sa.Column("source", sa.String(16), nullable=False,
                                           server_default="manual"))
    op.create_table(
        "directories", *_stamps(),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
                  nullable=False, unique=True),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("scim_token_hash", sa.String(64), nullable=True, unique=True),
        sa.Column("scim_token_prefix", sa.String(12), nullable=True),
        sa.Column("google_config_encrypted", sa.Text(), nullable=True),
        sa.Column("google_client_email", sa.String(320), nullable=True),
        sa.Column("default_role", sa.String(32), nullable=True),
        sa.Column("last_sync_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_sync_ok", sa.Boolean(), nullable=True),
        sa.Column("last_sync_detail", sa.String(500), nullable=True),
        sa.Column("created_by", sa.String(32), nullable=False),
    )
    op.create_table(
        "directory_users", *_stamps(), _workspace(),
        sa.Column("user_id", sa.String(32), sa.ForeignKey("users.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("external_id", sa.String(255), nullable=True),
        sa.Column("user_name", sa.String(320), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("display_name", sa.String(200), nullable=False),
        sa.Column("given_name", sa.String(100), nullable=True),
        sa.Column("family_name", sa.String(100), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.UniqueConstraint("workspace_id", "user_name", name="uq_dir_user_name"),
    )
    op.create_index("ix_directory_users_user", "directory_users", ["user_id"])
    op.create_table(
        "directory_groups", *_stamps(), _workspace(),
        sa.Column("external_id", sa.String(255), nullable=True),
        sa.Column("display_name", sa.String(255), nullable=False),
        sa.Column("role", sa.String(32), nullable=True),
    )
    op.create_table(
        "directory_group_members",
        sa.Column("group_id", sa.String(32),
                  sa.ForeignKey("directory_groups.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("directory_user_id", sa.String(32),
                  sa.ForeignKey("directory_users.id", ondelete="CASCADE"), primary_key=True),
    )


def downgrade() -> None:
    op.drop_table("directory_group_members")
    op.drop_table("directory_groups")
    op.drop_index("ix_directory_users_user", table_name="directory_users")
    op.drop_table("directory_users")
    op.drop_table("directories")
    op.drop_column("memberships", "source")
