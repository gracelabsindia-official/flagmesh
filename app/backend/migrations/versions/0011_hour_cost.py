"""workspaces.hour_cost: cost of one hour of user-facing outage, for the leadership view

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-22 11:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("workspaces", sa.Column("hour_cost", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("workspaces", "hour_cost")
