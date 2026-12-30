"""Track concurrent edits to the established household plan."""
from alembic import op
import sqlalchemy as sa


revision = '006_settings_plan'
down_revision = '005_onboarding_plan'


def upgrade():
    op.add_column("household", sa.Column("plan_revision", sa.Integer(), nullable=False, server_default="0"))
