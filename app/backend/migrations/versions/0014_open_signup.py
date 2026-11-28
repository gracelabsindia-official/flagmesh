"""workspaces.open_signup: companies created through sign-up that new accounts may join

Revision ID: 0014
Revises: 0013
Create Date: 2026-11-28 23:30:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("workspaces", sa.Column("open_signup", sa.Boolean(), nullable=False,
                                          server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("workspaces", "open_signup")
