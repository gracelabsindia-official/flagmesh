"""resources.monthly_cost and features.hour_cost: what a service costs to run and what an hour of
a feature being down costs, both entered by the team (null = not set, never guessed)

Revision ID: 0013
Revises: 0012
Create Date: 2026-11-22 12:40:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("resources", sa.Column("monthly_cost", sa.Integer(), nullable=True))
    op.add_column("features", sa.Column("hour_cost", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("features", "hour_cost")
    op.drop_column("resources", "monthly_cost")
