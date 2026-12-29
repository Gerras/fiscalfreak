"""Store a single resumable onboarding draft alongside the household marker."""
from alembic import op
import sqlalchemy as sa


revision = '004_onboarding_draft'
down_revision = '003_planning_records'


def upgrade():
    op.create_table('onboarding_draft',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('revision', sa.Integer(), nullable=False),
        sa.Column('page', sa.Text(), nullable=False),
        sa.Column('payload', sa.Text(), nullable=False),
        sa.CheckConstraint('revision > 0'),
        sa.ForeignKeyConstraint(['id'], ['household.id']),
        sa.PrimaryKeyConstraint('id'),
    )
