"""interactive sign-in: passwords, lockout, OIDC identities, session tokens

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-19 20:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)


def _base_columns() -> list[sa.Column]:
    return [sa.Column("id", sa.String(32), primary_key=True),
            sa.Column("created_at", TS, nullable=False),
            sa.Column("updated_at", TS, nullable=False)]


def upgrade() -> None:
    with op.batch_alter_table("users") as t:
        t.add_column(sa.Column("password_hash", sa.String(255), nullable=True))
        t.add_column(sa.Column("failed_logins", sa.Integer(), nullable=False, server_default="0"))
        t.add_column(sa.Column("locked_until", TS, nullable=True))
        t.add_column(sa.Column("last_login_at", TS, nullable=True))
    with op.batch_alter_table("api_tokens") as t:
        t.add_column(sa.Column("kind", sa.String(16), nullable=False, server_default="api"))
        t.add_column(sa.Column("expires_at", TS, nullable=True))
    op.create_table(
        "user_identities", *_base_columns(),
        sa.Column("user_id", sa.String(32), sa.ForeignKey("users.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("provider", sa.String(32), nullable=False),
        sa.Column("subject", sa.String(255), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.UniqueConstraint("provider", "subject"),
    )
    op.create_table(
        "oidc_login_states", *_base_columns(),
        sa.Column("state", sa.String(64), nullable=False, unique=True),
        sa.Column("provider", sa.String(32), nullable=False),
        sa.Column("nonce", sa.String(64), nullable=False),
        sa.Column("code_verifier", sa.String(128), nullable=False),
        sa.Column("expires_at", TS, nullable=False),
        sa.Column("used_at", TS, nullable=True),
    )


def downgrade() -> None:
    op.drop_table("oidc_login_states")
    op.drop_table("user_identities")
    with op.batch_alter_table("api_tokens") as t:
        t.drop_column("expires_at")
        t.drop_column("kind")
    with op.batch_alter_table("users") as t:
        for col in ("last_login_at", "locked_until", "failed_logins", "password_hash"):
            t.drop_column(col)
