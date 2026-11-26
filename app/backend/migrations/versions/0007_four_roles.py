"""four roles: admin, responder, engineer, viewer

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-20 16:30:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

NEW = {
    "owner": "admin", "platform_admin": "admin",
    "incident_commander": "responder", "release_manager": "responder",
    "developer": "engineer", "data_owner": "engineer",
    "observer": "viewer",
}
OLD = {"admin": "owner", "responder": "incident_commander", "engineer": "developer",
       "viewer": "observer"}


def _rename(mapping: dict[str, str]) -> None:
    for old, new in mapping.items():
        op.execute(sa.text("UPDATE memberships SET role = :new WHERE role = :old")
                   .bindparams(new=new, old=old))


def upgrade() -> None:
    _rename(NEW)


def downgrade() -> None:
    _rename(OLD)
