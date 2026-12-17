"""A posting remembers what its portal's list said of it: joined to another portal's offer, it is found there again

Revision ID: f5a2c8e3bd45
Revises: e4f1b7d2ac34
Create Date: 2026-12-17 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = 'f5a2c8e3bd45'
down_revision: str | None = 'e4f1b7d2ac34'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('offer_sources', sa.Column('list_key', sa.String(length=400), nullable=True))


def downgrade() -> None:
    op.drop_column('offer_sources', 'list_key')
