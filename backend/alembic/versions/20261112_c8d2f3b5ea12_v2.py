"""v2: one search of eight requirements, marks, applications, the first run's state, a pending CV

The profile edited by hand goes (the CV's reading is the profile), and so do the per-offer status
and its event log: an offer now carries independent marks (seen, saved, rejected) and a CV sent is
an application with its own stages and history. What v1 kept in those tables is not carried over
beyond the saved / rejected marks: it was the development account's only.

Revision ID: c8d2f3b5ea12
Revises: b7c1e2a4d901
Create Date: 2026-11-12 11:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = 'c8d2f3b5ea12'
down_revision: str | None = 'b7c1e2a4d901'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSONB = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql')


def _stamps() -> list[sa.Column]:
    return [
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    ]


def upgrade() -> None:
    # The search: one per person (the latest stays), three ways of working, languages, what is not wanted
    op.execute("DELETE FROM searches s USING searches newer WHERE newer.user_id = s.user_id "
               "AND (newer.updated_at, newer.id) > (s.updated_at, s.id)")
    op.add_column('searches', sa.Column('hybrid', sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column('searches', sa.Column('office', sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column('searches', sa.Column('languages', JSONB, server_default='{}', nullable=False))
    op.add_column('searches', sa.Column('excluded', JSONB, server_default='[]', nullable=False))
    op.add_column('searches', sa.Column('searched_at', sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE searches SET hybrid = onsite, office = onsite, searched_at = last_viewed_at")
    op.execute("UPDATE searches s SET excluded = p.excluded_skills FROM profiles p WHERE p.user_id = s.user_id")
    for column in ('hybrid', 'office', 'languages', 'excluded'):
        op.alter_column('searches', column, server_default=None)
    op.drop_column('searches', 'onsite')
    op.drop_column('searches', 'name')
    op.drop_index(op.f('ix_searches_user_id'), table_name='searches')
    op.create_unique_constraint(op.f('uq_searches_user_id'), 'searches', ['user_id'])

    # The marks on an offer, each on its own
    op.add_column('user_offers', sa.Column('saved', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column('user_offers', sa.Column('gone', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.execute("UPDATE user_offers SET saved = (status = 'saved'), gone = (status = 'dismissed')")
    op.alter_column('user_offers', 'saved', server_default=None)
    op.alter_column('user_offers', 'gone', server_default=None)
    op.drop_index(op.f('ix_user_offers_status'), table_name='user_offers')
    for column in ('status', 'status_at', 'dismiss_reason', 'note'):
        op.drop_column('user_offers', column)
    op.drop_index(op.f('ix_offer_events_user_id'), table_name='offer_events')
    op.drop_index(op.f('ix_offer_events_offer_id'), table_name='offer_events')
    op.drop_table('offer_events')
    op.drop_table('profiles')

    op.create_table(
        'applications',
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('offer_id', sa.Integer(), nullable=False),
        sa.Column('reach', sa.SmallInteger(), nullable=False),
        sa.Column('sent_on', sa.Date(), nullable=False),
        sa.Column('talk_on', sa.Date(), nullable=True),
        sa.Column('offer_on', sa.Date(), nullable=True),
        sa.Column('closed', sa.String(length=12), nullable=True),
        sa.Column('closed_on', sa.Date(), nullable=True),
        sa.Column('next', sa.String(length=200), nullable=True),
        sa.Column('term', sa.String(length=80), nullable=True),
        sa.Column('short', sa.String(length=40), nullable=True),
        sa.Column('answer_by', sa.String(length=200), nullable=True),
        sa.Column('note', sa.Text(), nullable=False),
        sa.Column('events', JSONB, nullable=False),
        *_stamps(),
        sa.ForeignKeyConstraint(['offer_id'], ['offers.id'], name=op.f('fk_applications_offer_id_offers'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_applications_user_id_users'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id', 'offer_id', name=op.f('pk_applications')),
    )
    op.create_table(
        'flows',
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('data', JSONB, nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_flows_user_id_users'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id', name=op.f('pk_flows')),
    )

    # A newer CV can wait beside the one on file
    op.add_column('cv_documents', sa.Column('pending', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.alter_column('cv_documents', 'pending', server_default=None)
    op.drop_column('cv_documents', 'applied_at')
    op.drop_constraint(op.f('uq_cv_documents_user_id'), 'cv_documents', type_='unique')
    op.create_unique_constraint(op.f('uq_cv_documents_user_id_pending'), 'cv_documents', ['user_id', 'pending'])


def downgrade() -> None:
    op.execute("DELETE FROM cv_documents WHERE pending")
    op.drop_constraint(op.f('uq_cv_documents_user_id_pending'), 'cv_documents', type_='unique')
    op.create_unique_constraint(op.f('uq_cv_documents_user_id'), 'cv_documents', ['user_id'])
    op.add_column('cv_documents', sa.Column('applied_at', sa.DateTime(timezone=True), nullable=True))
    op.drop_column('cv_documents', 'pending')

    op.drop_table('flows')
    op.drop_table('applications')

    op.create_table(
        'profiles',
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('skills', JSONB, nullable=False),
        sa.Column('excluded_skills', JSONB, nullable=False),
        sa.Column('languages', JSONB, nullable=False),
        sa.Column('years', sa.Integer(), nullable=True),
        *_stamps(),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_profiles_user_id_users'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id', name=op.f('pk_profiles')),
    )
    op.create_table(
        'offer_events',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('offer_id', sa.Integer(), nullable=False),
        sa.Column('kind', sa.String(length=20), nullable=False),
        sa.Column('at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('note', sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(['offer_id'], ['offers.id'], name=op.f('fk_offer_events_offer_id_offers'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_offer_events_user_id_users'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_offer_events')),
    )
    op.create_index(op.f('ix_offer_events_offer_id'), 'offer_events', ['offer_id'], unique=False)
    op.create_index(op.f('ix_offer_events_user_id'), 'offer_events', ['user_id'], unique=False)

    op.add_column('user_offers', sa.Column('status', sa.String(length=12), server_default='new', nullable=False))
    op.add_column('user_offers', sa.Column('status_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('user_offers', sa.Column('dismiss_reason', sa.String(length=40), nullable=True))
    op.add_column('user_offers', sa.Column('note', sa.Text(), nullable=True))
    op.execute("UPDATE user_offers SET status = CASE WHEN gone THEN 'dismissed' WHEN saved THEN 'saved' "
               "WHEN seen_at IS NOT NULL THEN 'seen' ELSE 'new' END")
    op.alter_column('user_offers', 'status', server_default=None)
    op.create_index(op.f('ix_user_offers_status'), 'user_offers', ['status'], unique=False)
    op.drop_column('user_offers', 'gone')
    op.drop_column('user_offers', 'saved')

    op.drop_constraint(op.f('uq_searches_user_id'), 'searches', type_='unique')
    op.create_index(op.f('ix_searches_user_id'), 'searches', ['user_id'], unique=False)
    op.add_column('searches', sa.Column('name', sa.String(length=160), server_default='', nullable=False))
    op.add_column('searches', sa.Column('onsite', sa.Boolean(), server_default=sa.true(), nullable=False))
    op.execute("UPDATE searches SET onsite = (hybrid OR office)")
    op.alter_column('searches', 'name', server_default=None)
    op.alter_column('searches', 'onsite', server_default=None)
    for column in ('searched_at', 'excluded', 'languages', 'office', 'hybrid'):
        op.drop_column('searches', column)
