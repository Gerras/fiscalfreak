"""Local SQLite storage, one-time migration and revision-checked rule editing."""
import argparse
import csv
import datetime as dt
import json
import re
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import func, select, update
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import DBAPIError

import plan_records
from database import migrations
from database.connection import connect, engine_for
from database.models import Base, MonthlyPlan, Savings, TransactionDecision, transactions
from migrations.versions import initial, report_options
from settings import DATA_DIR, ROOT

DB = DATA_DIR / "finance.db"
DEMO_EXPORT = "demo-transactions.csv"
RULE_TABLES = {"merchants": "merchant_rules", "recurring": "recurring"}


def backup():
    folder = DATA_DIR / "backups"
    folder.mkdir(exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    path = folder / f"finance-{stamp}.db"
    with closing(connect(DB, "ro")) as source, closing(connect(path, "rwc")) as target:
        source.backup(target)
        if target.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Database backup failed integrity check")
    return path


@contextmanager
def _connection(path, mode):
    try:
        with engine_for(path, mode).begin() as connection:
            yield connection
    except DBAPIError as error:
        # The CLI and HTTP handlers expect sqlite3 errors without SQL or bound values.
        raise error.orig from None


@contextmanager
def transaction(write=False, snapshot=False):
    """Hold a consistent read snapshot or serialize the entire read-modify-write."""
    with _connection(DB, "rw" if write else "ro") as connection:
        if not migrations.is_current(connection.connection.driver_connection):
            raise ValueError("Unsupported finance.db version")
        if snapshot:
            backup()
        yield connection


@contextmanager
def session(write=False, snapshot=False):
    """Expose the same driver connection to existing sqlite3 queries."""
    with transaction(write, snapshot) as connection:
        yield connection.connection.driver_connection


def read_rules(db, name):
    table = RULE_TABLES[name]
    result = []
    for row in db.execute(f"SELECT * FROM {table} ORDER BY position"):
        # Preserve optional field presence, including explicit nulls, and JSON key order.
        item = {}
        for field in json.loads(row["fields"]):
            if field == "amount":
                cents = row["amount_cents"]
                item[field] = cents // 100 if row["amount_is_integer"] else cents / 100
            else:
                item[field] = row[field]
        result.append(item)
    return result


def write_rules(connection, name, rules, *, sync_services=True):
    from analyze import recurring_forecast, watched_merchants

    db = connection.connection.driver_connection
    table = RULE_TABLES[name]
    if not isinstance(rules, list):
        raise ValueError("Expected a list of rules")
    allowed = {row["name"] for row in db.execute(f"PRAGMA table_info({table})")}
    allowed -= {"position", "fields", "amount_cents", "amount_is_integer"}
    db.execute(f"DELETE FROM {table}")
    ids = {}
    for position, item in enumerate(rules):
        if name == "recurring" and isinstance(item, dict) and "id" in item:
            item = item.copy()
            ids[position] = item.pop("id")
            if not isinstance(ids[position], str):
                raise ValueError("Invalid recurring ID")
        if not isinstance(item, dict) or set(item) - (allowed | {"amount"}):
            raise ValueError(f"Invalid {name} entry {position}")
        if name == "merchants":
            re.compile(item["pattern"], re.I)
            if not isinstance(item["category"], str):
                raise ValueError("Invalid category")
        else:
            if not isinstance(item["name"], str) or "amount" not in item:
                raise ValueError("Invalid recurring name")
        values = dict(item)
        if "amount" in values:
            raw_amount = values.pop("amount")
            if type(raw_amount) not in (int, float):
                raise ValueError("Expected a numeric amount")
            amount = Decimal(str(raw_amount)) * 100
            if not amount.is_finite() or amount != int(amount):
                raise ValueError("Expected a whole number of cents")
            values["amount_cents"] = int(amount)
        for field, value in values.items():
            if field in ("confirmed_count", "billing_day", "amount_cents"):
                if type(value) is not int and not (field == "billing_day" and value is None):
                    raise ValueError(f"Invalid {field}")
            elif value is not None and not isinstance(value, str):
                raise ValueError(f"Invalid {field}")
        values.update(position=position, fields=json.dumps(list(item)))
        if "amount" in item:
            values["amount_is_integer"] = type(item["amount"]) is int
        columns = ", ".join(values)
        placeholders = ", ".join("?" for _ in values)
        db.execute(f"INSERT INTO {table} ({columns}) VALUES ({placeholders})", tuple(values.values()))
    if name == "recurring":
        recurring_forecast(rules, dt.date.today())
        watched_merchants(rules)
        if sync_services:
            plan_records.sync_services(connection, ids)
    db.execute("""INSERT INTO rule_revisions VALUES (?, 1)
                  ON CONFLICT(name) DO UPDATE SET revision = revision + 1""", (name,))


def write_monthly(db, snapshot):
    """Preserve legacy JSON and demo snapshots, including their separately recorded totals."""
    count = len(snapshot["remaining"])
    if any(len(row) != count + 1 for row in snapshot["history"].values()):
        raise ValueError("Unexpected Monthly history dimensions")
    db.execute("INSERT OR REPLACE INTO monthly_snapshot VALUES (1, ?, ?, ?)",
               (snapshot["asOf"], snapshot["cash"], snapshot["reserve"]))
    db.execute("DELETE FROM monthly_remaining")
    db.executemany("INSERT INTO monthly_remaining VALUES (?, ?)", enumerate(snapshot["remaining"]))
    db.executemany("INSERT OR REPLACE INTO monthly_history VALUES (?, ?, ?)",
                   ((month, bill, amount) for month, row in snapshot["history"].items()
                    for bill, amount in enumerate(row)))


def read_monthly(db):
    row = db.execute("SELECT * FROM monthly_snapshot").fetchone()
    history = {}
    for month, amount in db.execute("SELECT month, amount_cents FROM monthly_history ORDER BY month, bill"):
        history.setdefault(month, []).append(amount)
    remaining = [value for value, in db.execute("SELECT amount_cents FROM monthly_remaining ORDER BY bill")]
    if row is None and not history and not remaining:
        return None
    return dict(asOf=row["as_of"] if row else "", cash=row["cash_cents"] if row else None,
                reserve=row["reserve_cents"] if row else None,
                remaining=remaining, history=history)


def read_plans(db):
    plans = {month: dict(revision=revision, plan={})
             for month, revision in db.execute("SELECT month, revision FROM monthly_plans ORDER BY month")}
    for month, field, value in db.execute("SELECT month, field, value FROM monthly_overrides ORDER BY rowid"):
        plans[month]["plan"][field] = bool(value) if field.startswith(("midmonth-", "include-", "carry-")) else value
    return plans


def read_savings(db):
    row = db.execute("SELECT revision FROM savings").fetchone()
    if row is None:
        return None
    plan = {"accounts": [], "allocations": []}
    for group, name, amount in db.execute(
            "SELECT group_name, name, amount_cents FROM savings_entries ORDER BY position"):
        plan[group].append(dict(name=name, amount=amount))
    return dict(revision=row[0], plan=plan)


def write_plan(db, month, revision, plan, *, bill_indices=None):
    from serve_dashboard import validate_plan, validate_savings

    if type(revision) is not int:
        raise ValueError("Invalid revision")
    if month is None:
        validate_savings(plan)
        db.execute("INSERT OR REPLACE INTO savings VALUES (1, ?)", (revision,))
        db.execute("DELETE FROM savings_entries")
        db.executemany("INSERT INTO savings_entries VALUES (?, ?, ?, ?)",
                       ((group, index, row["name"], row["amount"])
                        for group, rows in plan.items() for index, row in enumerate(rows)))
    else:
        validate_plan(plan, bill_indices=bill_indices)
        db.execute("INSERT OR REPLACE INTO monthly_plans VALUES (?, ?)", (month, revision))
        db.executemany("INSERT INTO monthly_overrides VALUES (?, ?, ?)",
                       ((month, field, value) for field, value in plan.items()))


def update_plan(month, revision, plan):
    with transaction(write=True) as connection:
        if month is None:
            query = select(Savings.revision)
        else:
            query = select(MonthlyPlan.revision).where(MonthlyPlan.month == month)
        if (connection.scalar(query) or 0) != revision:
            return False
        db = connection.connection.driver_connection
        indices = None
        if month is not None:
            from monthly import bill_indices
            indices = bill_indices(connection)
        write_plan(db, month, revision + 1, plan, bill_indices=indices)
        if month is not None:
            db.execute("UPDATE household SET plan_revision = plan_revision + 1 WHERE state = 'established'")
        return True


def seed(connection):
    db = connection.connection.driver_connection

    def config(name, default=None):
        path = DATA_DIR / "config" / f"{name}.json"
        if not path.exists() and default is not None:
            return default
        return json.loads(path.read_text(encoding="utf-8"))

    for name in RULE_TABLES:
        write_rules(connection, name, config(name))
    snapshot = config("monthly_history", {})
    if snapshot:
        write_monthly(db, snapshot)
    payments = config("monthly_payments", {})
    if payments:
        db.execute("INSERT INTO monthly_payments VALUES (1, ?, ?)",
                   (payments["paidThrough"], payments.get("note")))
    for month, record in config("monthly_plans", {}).items():
        write_plan(db, month, **record)
    savings = config("savings", {}) or empty_savings()
    write_plan(db, None, **savings)


def store_export(db, name, rows, intervals):
    """Replace one source's rows and coverage inside the caller's transaction."""
    db.execute("INSERT OR IGNORE INTO exports VALUES (?)", (name,))
    db.execute("DELETE FROM source_rows WHERE source=?", (name,))
    db.execute("DELETE FROM coverage WHERE source=?", (name,))
    for account, dates in intervals.items():
        db.execute("INSERT OR IGNORE INTO accounts VALUES (?)", (account,))
        db.executemany("INSERT INTO coverage VALUES (?, ?, ?, ?)",
                       ((name, account, start.isoformat(), end.isoformat()) for start, end in dates))
    db.executemany("INSERT INTO source_rows VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                   ((name, i, row["account"], row["date"], row["description"], row["amount"],
                     row["status"], row["kind"]) for i, row in enumerate(rows)))


def load_exports(db, paths):
    """Refresh available exports and keep archived rows for missing source files."""
    from analyze import load_file

    available = {path.name: path for path in paths}
    stored = {row[0] for row in db.execute("SELECT name FROM exports")}
    for name in sorted(stored | available.keys()):
        if name in available:
            store_export(db, name, *load_file(available[name]))
        else:
            print(f"Using stored export for missing file {name}")
        rows = [dict(row) for row in db.execute(
            """SELECT source, account, date, description, amount_cents AS amount, status, kind
               FROM source_rows WHERE source=? ORDER BY position""", (name,))]
        intervals = {}
        for account, start, end in db.execute(
                "SELECT account, start, end FROM coverage WHERE source=? ORDER BY account, start, end", (name,)):
            intervals.setdefault(account, []).append((dt.date.fromisoformat(start), dt.date.fromisoformat(end)))
        yield Path(name), rows, intervals


def save_decision(connection, transaction_id, *, merchant, category, kind, revision):
    """Save one occurrence in a write transaction. Revision zero expects no prior decision."""
    from analyze import norm, validate_kind, watched_merchants

    row = connection.execute(
        select(transactions.c.amount_cents, transactions.c.status,
               transactions.c.date, transactions.c.merchant, transactions.c.kind,
               func.coalesce(TransactionDecision.revision, 0).label("revision"))
        .select_from(transactions.outerjoin(TransactionDecision.__table__))
        .where(transactions.c.id == transaction_id)
    ).one_or_none()
    if row is None:
        raise ValueError("Unknown transaction")
    if row.status != "posted":
        raise ValueError("Only posted transactions can be classified")
    if type(revision) is not int or revision != row.revision:
        raise ValueError("Stale transaction decision")
    if not merchant.strip() or not category.strip() or not kind:
        raise ValueError("Incomplete transaction decision")
    if kind == "review" or (kind == "reward" and row.amount_cents > 0):
        raise ValueError("Invalid transaction decision kind")
    validate_kind(kind, row.amount_cents)
    if (row.kind == kind == "expense" and row.amount_cents > 0
            and norm(row.merchant) != norm(merchant)):
        # A rename can detach the charge from its recurring review cutoff.
        db = connection.connection.driver_connection
        watch = watched_merchants(read_rules(db, "recurring")).get(norm(row.merchant))
        if watch and dt.date.fromisoformat(row.date) > watch[0]:
            raise ValueError("Renaming this merchant would hide a cancellation or repeat purchase warning")
    classification = dict(merchant=merchant, category=category, kind=kind)
    values = dict(**classification, revision=revision + 1)
    connection.execute(
        sqlite_insert(TransactionDecision).values(transaction_id=transaction_id, **values)
        .on_conflict_do_update(index_elements=[TransactionDecision.transaction_id], set_=values)
    )
    # Reports and paged spending queries read the effective ledger directly.
    connection.execute(update(transactions).where(transactions.c.id == transaction_id).values(**classification))
    return revision + 1


def save_transactions(db, rows):
    old_ids = {row[0] for row in db.execute("SELECT id FROM transactions")}
    missing = old_ids - {row["id"] for row in rows}
    if missing:
        raise ValueError(f"Changed exports would remove {len(missing)} transactions. Check the original files.")
    db.executemany("""INSERT INTO transactions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                      ON CONFLICT(id) DO UPDATE SET status=excluded.status, kind=excluded.kind,
                      merchant=excluded.merchant, category=excluded.category,
                      occurrences=excluded.occurrences, duplicate_flag=excluded.duplicate_flag,
                      classification_note=excluded.classification_note,
                      review_reason=excluded.review_reason, included=excluded.included,
                      period=excluded.period""",
                   ((r["id"], r["account"], r["date"], r["description"], r["amount"], r["status"],
                     r["kind"], r["merchant"], r["category"], r["occurrences"], r["duplicate_flag"],
                     r.get("classification_note"), r["review_reason"], r["included"], r["period"])
                    for r in rows))
    db.execute("DELETE FROM transaction_sources")
    db.executemany("INSERT INTO transaction_sources VALUES (?, ?)",
                   ((r["id"], source) for r in rows for source in r["source_names"]))


@dataclass(frozen=True)
class ReportOptions:
    start: dt.date | None = None
    end: dt.date | None = None
    cycle_day: int | None = None
    include_pending: bool = False
    as_of: dt.date | None = None


def save_report_options(db, options):
    """Only the standard intake updates the shared dashboard selection."""
    db.execute("DELETE FROM report_options")
    if options != ReportOptions():
        db.execute("INSERT INTO report_options VALUES (1, ?, ?, ?, ?, ?)", (
            options.start and options.start.isoformat(), options.end and options.end.isoformat(),
            options.cycle_day, options.include_pending, options.as_of and options.as_of.isoformat(),
        ))


def read_report_options(db):
    row = db.execute("SELECT * FROM report_options WHERE id=1").fetchone()
    if row is None:
        return ReportOptions()

    def date(key):
        return dt.date.fromisoformat(row[key]) if row[key] else None

    return ReportOptions(date("start"), date("end"), row["cycle_day"],
                         bool(row["include_pending"]), date("as_of"))


def read_transactions(db, *, start=dt.date.min, end=dt.date.max):
    """Read an inclusive date range in intake order, preserving duplicate occurrences."""
    return [dict(row) for row in db.execute("""
        SELECT id, account, date, description, amount_cents AS amount, status, kind,
               merchant, category, duplicate_flag, classification_note
        FROM transactions WHERE date BETWEEN ? AND ?
        ORDER BY date, account, description, amount_cents, id
    """, (start.isoformat(), end.isoformat()))]


def read_ledger(db, *, with_sources=False):
    rows = read_transactions(db)
    if with_sources:
        sources = {}
        for key, source in db.execute(
                "SELECT transaction_id, source FROM transaction_sources ORDER BY transaction_id, source"):
            sources.setdefault(key, []).append(source)
        for row in rows:
            row["sources"] = "; ".join(sources.get(row["id"], []))
    coverage = {}
    for account, start, end in db.execute(
            "SELECT account, start, end FROM coverage ORDER BY source, account, start, end"):
        coverage.setdefault(account, []).append((dt.date.fromisoformat(start), dt.date.fromisoformat(end)))
    return rows, coverage


def empty_savings():
    return dict(revision=0, plan={"accounts": [], "allocations": []})


def is_pristine(db):
    """Only a fresh, untouched database can be replaced by demo or restored data."""
    if not migrations.is_current(db) or read_savings(db) != empty_savings():
        return False
    if dict(db.execute("SELECT name, revision FROM rule_revisions")) != dict.fromkeys(RULE_TABLES, 1):
        return False
    return not any(
        db.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone()
        for table in Base.metadata.tables if table not in ("savings", "rule_revisions")
    )


def verify_database(db):
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        raise ValueError("Database integrity check failed")
    if db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("Invalid database references")


def upgrade():
    """Apply ordered upgrades atomically with a snapshot of the previous version."""
    with _connection(DB, "rw") as connection:
        db = connection.connection.driver_connection
        verify_database(db)
        previous = migrations.upgrade(connection, backup=backup)
        if previous in (initial.revision, report_options.revision):
            demo = ([row[0] for row in db.execute("SELECT name FROM exports")] == [DEMO_EXPORT]
                    and {row[0] for row in db.execute("SELECT id FROM accounts")} == {"demo-bank", "demo-card"})
            plan_records.initialize(connection, established=not is_pristine(db), demo=demo)
            plan_records.sync_services(connection, {})
        verify_database(db)
    return migrations.HEAD


def demo_seed():
    """Read the bundled fictional fixtures shared by the preview and CLI demo."""
    def sample(name):
        return json.loads((ROOT / "seeds" / f"{name}.json").read_text(encoding="utf-8"))

    return sample("categories"), sample("demo-accounts"), sample("demo-transactions")


def seed_demo(connection):
    """Load only synthetic entries into a new or untouched database."""
    from analyze import ingest, classify, summary

    db = connection.connection.driver_connection
    if not is_pristine(db):
        raise ValueError("Demo data requires an empty database")
    if any((DATA_DIR / "imports").rglob("*.csv")) or any((DATA_DIR / "imports").rglob("*.pdf")):
        raise ValueError("Demo data requires an empty imports directory")
    rules, accounts, demo = demo_seed()
    write_rules(connection, "merchants", rules)
    write_rules(connection, "recurring", demo["recurring"])
    write_plan(db, None, 1, accounts["savings"])
    today = dt.date.today()
    key = today.strftime("%Y-%m")
    amounts = demo["bills"]
    write_monthly(db, dict(asOf=today.isoformat(), cash=accounts["cash"], reserve=accounts["reserve"],
                           remaining=amounts, history={key: amounts + [sum(amounts)]}))
    with TemporaryDirectory(dir=DATA_DIR) as folder:
        path = Path(folder) / DEMO_EXPORT
        with path.open("w", newline="", encoding="utf-8") as stream:
            writer = csv.DictWriter(stream, ["date", "account", "merchant", "amount", "status", "kind"])
            writer.writeheader()
            for row in demo["transactions"]:
                date = today - dt.timedelta(days=row["daysAgo"])
                writer.writerow(dict(date=date, account=accounts["ledger"][row["account"]],
                                     merchant=row["merchant"], amount=row["amount"], status="posted",
                                     kind=row["kind"]))
        rows, coverage = ingest([path], db)
    for row in rows:
        classify(row, rules)
    options = ReportOptions(as_of=today)
    summary(rows, coverage, options, demo["recurring"])
    save_transactions(db, rows)
    plan_records.initialize(connection, established=False, demo=True)


def initialize(action):
    from analyze import analyze

    if DB.exists():
        if action != "seed-demo":
            raise ValueError("finance.db already exists. Refusing to replace it.")
        with transaction(write=True) as connection:
            seed_demo(connection)
            verify_database(connection.connection.driver_connection)
        return
    if DB != ROOT / "finance.db" and (ROOT / "finance.db").exists() and DATA_DIR == ROOT / "data":
        raise ValueError("Found a legacy database. Move it into data/ before starting the app.")
    for folder in ("imports/new-accounts", "imports/statements", "reports", "backups", "config"):
        (DATA_DIR / folder).mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=DATA_DIR) as folder:
        path = Path(folder) / "finance.db"
        with _connection(path, "rwc") as connection:
            migrations.upgrade(connection)
            db = connection.connection.driver_connection
            if action == "migrate":
                seed(connection)
                analyze(connection, migrate=True)
                plan_records.initialize(connection, established=True, demo=False)
            else:
                for name in RULE_TABLES:
                    write_rules(connection, name, [])
                write_plan(db, None, **empty_savings())
                if action == "seed-demo":
                    seed_demo(connection)
                else:
                    plan_records.initialize(connection, established=False, demo=False)
            verify_database(db)
        # Publish only after commit, without replacing another process's database.
        DB.hardlink_to(path)


def migrate():
    initialize("migrate")


def edit_rules(action, name, path):
    sidecar = path.with_name(path.name + ".rev")
    with transaction(write=action == "import", snapshot=action == "import") as connection:
        db = connection.connection.driver_connection
        revision = db.execute("SELECT revision FROM rule_revisions WHERE name=?", (name,)).fetchone()[0]
        token = f"{name}:{revision}"
        if name == "recurring":
            token += ":ids"
        if action == "export":
            rules = read_rules(db, name)
            if name == "recurring":
                ids = plan_records.service_ids(connection)
                for position, item in enumerate(rules):
                    item["id"] = ids[position]
            with path.open("x", encoding="utf-8") as file:
                json.dump(rules, file, indent=2, ensure_ascii=False)
            with sidecar.open("x", encoding="utf-8") as file:
                file.write(token)
        else:
            if sidecar.read_text(encoding="utf-8") != token:
                raise ValueError("Stale rules. Export the current revision before editing.")
            write_rules(connection, name, json.loads(path.read_text(encoding="utf-8")))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("migrate")
    commands.add_parser("init")
    commands.add_parser("seed-demo")
    commands.add_parser("upgrade")
    commands.add_parser("reports")
    restore_command = commands.add_parser("restore")
    restore_command.add_argument("path", type=Path)
    commands.add_parser("backup")
    for action in ("export", "import"):
        command = commands.add_parser(action)
        command.add_argument("name", choices=RULE_TABLES)
        command.add_argument("path", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "migrate":
            migrate()
            print(f"Created {DB}")
        elif args.action in ("init", "seed-demo"):
            from analyze import analyze
            initialize(args.action)
            with transaction() as connection:
                analyze(connection, reports_only=True)
            print(f"Initialized {DB}")
        elif args.action == "reports":
            from analyze import analyze
            with transaction() as connection:
                analyze(connection, reports_only=True)
            print(f"Generated reports in {DATA_DIR / 'reports'}")
        elif args.action == "upgrade":
            print(f"Database schema version {upgrade()}")
        elif args.action == "restore":
            from portable_backup import restore
            restore(args.path)
        elif args.action == "backup":
            print(backup())
        else:
            edit_rules(args.action, args.name, args.path)
    except (OSError, sqlite3.Error, ValueError, KeyError, TypeError, ArithmeticError, re.error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
