"""Retain the second day of a twice-monthly bill, including month-end schedules."""
from alembic import op
import sqlalchemy as sa


revision = '007_bill_schedule'
down_revision = '006_settings_plan'


def upgrade():
    op.add_column("commitments", sa.Column("second_day", sa.Integer(), nullable=True))
