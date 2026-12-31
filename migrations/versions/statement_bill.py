"""Link new statement evidence to a stable bill without guessing legacy matches."""
from alembic import op


revision = "008_statement_bill"
down_revision = "007_bill_schedule"


def upgrade():
    op.execute("ALTER TABLE statements ADD COLUMN bill_id TEXT REFERENCES bills(id)")
