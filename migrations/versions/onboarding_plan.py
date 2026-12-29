"""Preserve household identity, account details and the first scheduled due date."""
from alembic import op
import sqlalchemy as sa


revision = '005_onboarding_plan'
down_revision = '004_onboarding_draft'


def upgrade():
    op.add_column("household", sa.Column("name", sa.Text()))
    op.add_column("plan_accounts", sa.Column("kind", sa.Text()))
    op.add_column("plan_accounts", sa.Column("institution", sa.Text()))
    op.add_column("commitments", sa.Column("first_due", sa.Text()))
