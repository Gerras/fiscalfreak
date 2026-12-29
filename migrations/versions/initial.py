"""Create the original ledger, rule and household tables."""
from alembic import op

revision = "001_initial"
down_revision = None

DDL = (
    "CREATE TABLE accounts (id TEXT PRIMARY KEY)",
    "CREATE TABLE exports (name TEXT PRIMARY KEY)",
    """CREATE TABLE source_rows (
        source TEXT REFERENCES exports(name) ON DELETE CASCADE, position INTEGER,
        account TEXT REFERENCES accounts(id), date TEXT, description TEXT,
        amount_cents INTEGER, status TEXT, kind TEXT,
        PRIMARY KEY(source, position)
    )""",
    """CREATE TABLE coverage (
        source TEXT REFERENCES exports(name) ON DELETE CASCADE,
        account TEXT REFERENCES accounts(id), start TEXT, end TEXT,
        PRIMARY KEY(source, account, start, end)
    )""",
    """CREATE TABLE transactions (
        id TEXT PRIMARY KEY, account TEXT REFERENCES accounts(id), date TEXT,
        description TEXT, amount_cents INTEGER, status TEXT, kind TEXT,
        merchant TEXT, category TEXT, occurrences INTEGER, duplicate_flag TEXT,
        classification_note TEXT, review_reason TEXT, included INTEGER, period TEXT
    )""",
    "CREATE INDEX transaction_dates ON transactions(date, account)",
    """CREATE TABLE transaction_sources (
        transaction_id TEXT REFERENCES transactions(id) ON DELETE CASCADE,
        source TEXT REFERENCES exports(name), PRIMARY KEY(transaction_id, source)
    )""",
    "CREATE TABLE rule_revisions (name TEXT PRIMARY KEY, revision INTEGER NOT NULL)",
    """CREATE TABLE merchant_rules (
        position INTEGER PRIMARY KEY, fields TEXT, pattern TEXT, account TEXT, date TEXT,
        start TEXT, end TEXT, amount_cents INTEGER, amount_is_integer INTEGER, kind TEXT, category TEXT,
        merchant TEXT, review_reason TEXT, confirmed_count INTEGER
    )""",
    """CREATE TABLE recurring (
        position INTEGER PRIMARY KEY, fields TEXT, name TEXT, amount_cents INTEGER, amount_is_integer INTEGER,
        frequency TEXT, billing_day INTEGER, category TEXT, status TEXT, note TEXT,
        renewal_month TEXT, review_after TEXT, final_payment TEXT
    )""",
    """CREATE TABLE monthly_snapshot (
        id INTEGER PRIMARY KEY CHECK(id=1), as_of TEXT, cash_cents INTEGER, reserve_cents INTEGER
    )""",
    "CREATE TABLE monthly_remaining (bill INTEGER PRIMARY KEY, amount_cents INTEGER)",
    """CREATE TABLE monthly_history (
        month TEXT, bill INTEGER, amount_cents INTEGER, PRIMARY KEY(month, bill)
    )""",
    """CREATE TABLE monthly_payments (
        id INTEGER PRIMARY KEY CHECK(id=1), paid_through TEXT, note TEXT
    )""",
    "CREATE TABLE monthly_plans (month TEXT PRIMARY KEY, revision INTEGER NOT NULL)",
    """CREATE TABLE monthly_overrides (
        month TEXT REFERENCES monthly_plans(month) ON DELETE CASCADE,
        field TEXT, value INTEGER, PRIMARY KEY(month, field)
    )""",
    "CREATE TABLE savings (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL)",
    """CREATE TABLE savings_entries (
        group_name TEXT, position INTEGER, name TEXT, amount_cents INTEGER,
        PRIMARY KEY(group_name, position)
    )""",
    "CREATE TABLE balances (date TEXT PRIMARY KEY, amount_cents INTEGER)",
    "CREATE TABLE statements (source TEXT PRIMARY KEY, card TEXT, due TEXT, amount_cents INTEGER)",
)


def _reflectable(statement):
    """SQLAlchemy reflects cascade actions on table-level foreign keys only."""
    keys = []
    for column, target in (("transaction_id", "transactions(id)"), ("source", "exports(name)"),
                           ("month", "monthly_plans(month)"), ("account", "accounts(id)")):
        reference = f"REFERENCES {target}"
        if f"{column} TEXT {reference}" not in statement:
            continue
        if f"{reference} ON DELETE CASCADE" in statement:
            reference += " ON DELETE CASCADE"
        statement = statement.replace(f"{column} TEXT {reference}", f"{column} TEXT")
        keys.append(f"FOREIGN KEY({column}) {reference}")
    return statement[:-1] + ", " + ", ".join(keys) + ")"


def upgrade():
    for statement in DDL:
        op.execute(_reflectable(statement) if "ON DELETE CASCADE" in statement else statement)
