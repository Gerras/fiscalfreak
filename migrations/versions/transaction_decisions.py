"""Store individual classifications separately from imported evidence and merchant rules."""
from alembic import op
import sqlalchemy as sa


revision = "009_transaction_decisions"
down_revision = "008_statement_bill"


def upgrade():
    op.create_table(
        "transaction_decisions",
        sa.Column("transaction_id", sa.Text(), sa.ForeignKey("transactions.id"), primary_key=True),
        sa.Column("merchant", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.CheckConstraint("revision > 0"),
    )
