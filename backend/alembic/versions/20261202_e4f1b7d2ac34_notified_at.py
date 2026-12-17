"""A search remembers when its last mail about new offers went: the next one tells only what came since

Revision ID: e4f1b7d2ac34
Revises: d9e3a4c6fb23
Create Date: 2026-12-02 09:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = 'e4f1b7d2ac34'
down_revision: str | None = 'd9e3a4c6fb23'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('searches', sa.Column('notified_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('searches', 'notified_at')
