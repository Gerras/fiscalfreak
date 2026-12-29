"""Persist report dates, cycle and pending filters."""
from alembic import op

revision = "002_report_options"
down_revision = "001_initial"

DDL = (
    """CREATE TABLE report_options (
        id INTEGER PRIMARY KEY CHECK(id=1), start TEXT, end TEXT,
        cycle_day INTEGER CHECK(cycle_day BETWEEN 1 AND 28),
        include_pending INTEGER NOT NULL CHECK(include_pending IN (0,1)), as_of TEXT
    )""",
)


def upgrade():
    for statement in DDL:
        op.execute(statement)
