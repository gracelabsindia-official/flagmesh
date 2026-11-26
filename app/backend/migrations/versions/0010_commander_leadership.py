"""role names: responder -> commander, viewer -> leadership

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-22 10:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

COLUMNS = [("memberships", "role"), ("directories", "default_role"),
           ("directory_groups", "role"), ("team_requests", "owner_role")]
NEW = {"responder": "commander", "viewer": "leadership"}


def _rename(mapping: dict[str, str]) -> None:
    for table, column in COLUMNS:
        for old, new in mapping.items():
            op.execute(sa.text(f"UPDATE {table} SET {column} = :new WHERE {column} = :old")
                       .bindparams(new=new, old=old))


def upgrade() -> None:
    _rename(NEW)


def downgrade() -> None:
    _rename({v: k for k, v in NEW.items()})
