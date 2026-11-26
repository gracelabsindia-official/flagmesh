"""team requests: anyone asks, the owning role picks it up

Revision ID: 0009
Revises: 0008
Create Date: 2026-11-21 16:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "team_requests",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column("priority", sa.String(12), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("owner_role", sa.String(32), nullable=False),
        sa.Column("created_by", sa.String(32), nullable=False),
        sa.Column("assignee_id", sa.String(32), nullable=True),
        sa.Column("incident_id", sa.String(32), nullable=True),
        sa.Column("subject", sa.String(120), nullable=True),
        sa.Column("resolution", sa.String(1000), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_team_requests_ws_status", "team_requests", ["workspace_id", "status"])


def downgrade() -> None:
    op.drop_index("ix_team_requests_ws_status", table_name="team_requests")
    op.drop_table("team_requests")
