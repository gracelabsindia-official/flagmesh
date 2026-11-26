"""Alert subscriptions and deliveries, shareable reports, request subjects and topics

Revision ID: 0012
Revises: 0011
Create Date: 2026-11-22 02:30:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.add_column("team_requests", sa.Column("subject_type", sa.String(16), nullable=True))
    op.add_column("team_requests", sa.Column("subject_key", sa.String(120), nullable=True))
    op.add_column("team_requests", sa.Column("topic", sa.String(40), nullable=True))
    op.create_table(
        "alert_subscriptions",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32),
                  sa.ForeignKey("workspaces.id", ondelete="CASCADE"), index=True),
        sa.Column("user_id", sa.String(32), nullable=False),
        sa.Column("channel", sa.String(16), nullable=False),
        sa.Column("target", sa.Text(), nullable=False),
        sa.Column("target_hint", sa.String(120), nullable=False),
        sa.Column("events", sa.JSON(), nullable=False),
        sa.Column("min_severity", sa.String(12), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("last_sent_at", TS, nullable=True),
        sa.Column("last_error", sa.String(300), nullable=True),
        sa.Column("cursor_seq", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
    )
    op.create_table(
        "alert_deliveries",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("subscription_id", sa.String(32),
                  sa.ForeignKey("alert_subscriptions.id", ondelete="CASCADE"), index=True),
        sa.Column("audit_seq", sa.BigInteger(), nullable=False),
        sa.Column("event", sa.String(40), nullable=False),
        sa.Column("at", TS, nullable=False),
        sa.Column("ok", sa.Boolean(), nullable=False),
        sa.Column("summary", sa.String(300), nullable=False),
        sa.Column("error", sa.String(300), nullable=True),
        sa.UniqueConstraint("subscription_id", "audit_seq"),
    )
    op.create_table(
        "reports",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32),
                  sa.ForeignKey("workspaces.id", ondelete="CASCADE")),
        sa.Column("template", sa.String(24), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("params", sa.JSON(), nullable=False),
        sa.Column("snapshot", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(32), nullable=False),
        sa.Column("share_token", sa.String(64), nullable=True, unique=True),
        sa.Column("share_expires_at", TS, nullable=True),
        sa.Column("views", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
    )
    op.create_index("ix_reports_ws_created", "reports", ["workspace_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_reports_ws_created", "reports")
    op.drop_table("reports")
    op.drop_table("alert_deliveries")
    op.drop_table("alert_subscriptions")
    for c in ("topic", "subject_key", "subject_type"):
        op.drop_column("team_requests", c)
