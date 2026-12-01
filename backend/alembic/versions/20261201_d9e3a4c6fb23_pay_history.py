"""An offer remembers what it paid before: the pay an advert named, kept when the advert changes it

Revision ID: d9e3a4c6fb23
Revises: c8d2f3b5ea12
Create Date: 2026-12-01 11:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = 'd9e3a4c6fb23'
down_revision: str | None = 'c8d2f3b5ea12'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSONB = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql')


def upgrade() -> None:
    op.add_column('offers', sa.Column('pay_history', JSONB, server_default=sa.text("'[]'"), nullable=False))


def downgrade() -> None:
    op.drop_column('offers', 'pay_history')
