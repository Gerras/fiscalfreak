"""Shared financial records. Legacy snapshots and overrides retain their original keys."""
import json
from uuid import uuid4

import settings

SCHEMA = """
CREATE TABLE household (
    id INTEGER PRIMARY KEY CHECK(id=1),
    state TEXT NOT NULL CHECK(state IN ('demo', 'established', 'draft')),
    first_month TEXT, reserve_cents INTEGER
);
CREATE TABLE plan_accounts (
    id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id),
    name TEXT, provider TEXT, last_four TEXT, position INTEGER UNIQUE,
    spending INTEGER CHECK(spending IN (0,1)), archived INTEGER NOT NULL DEFAULT 0,
    closing_day INTEGER, due_day INTEGER
);
CREATE TABLE account_balances (
    account_id TEXT NOT NULL REFERENCES accounts(id),
    as_of TEXT NOT NULL, source TEXT NOT NULL, amount_cents INTEGER NOT NULL,
    PRIMARY KEY(account_id, as_of, source)
);
CREATE TABLE commitments (
    id TEXT PRIMARY KEY NOT NULL, amount_cents INTEGER, frequency TEXT,
    due_day INTEGER, effective_from TEXT, estimated INTEGER CHECK(estimated IN (0,1))
);
CREATE TABLE bills (
    id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL UNIQUE, legacy_index INTEGER UNIQUE,
    name TEXT, commitment_id TEXT UNIQUE REFERENCES commitments(id),
    funding_id TEXT REFERENCES accounts(id),
    midmonth INTEGER, included INTEGER, carry INTEGER, exclude_from TEXT
);
CREATE TABLE statement_cards (
    account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id),
    bill_id TEXT NOT NULL REFERENCES bills(id)
);
CREATE TABLE services (
    id TEXT PRIMARY KEY NOT NULL, commitment_id TEXT UNIQUE NOT NULL REFERENCES commitments(id),
    name TEXT NOT NULL, payment_id TEXT REFERENCES accounts(id), legacy_position INTEGER UNIQUE,
    archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE income (
    id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, destination_id TEXT NOT NULL REFERENCES accounts(id),
    amount_cents INTEGER, frequency TEXT NOT NULL, payday TEXT, day INTEGER, second_day INTEGER
);
CREATE TABLE contributions (
    id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, source_id TEXT NOT NULL REFERENCES accounts(id),
    destination_id TEXT REFERENCES accounts(id), due TEXT NOT NULL, amount_cents INTEGER NOT NULL,
    remaining_cents INTEGER NOT NULL
);
CREATE TABLE bill_months (
    month TEXT NOT NULL, bill_id TEXT NOT NULL REFERENCES bills(id),
    amount_cents INTEGER, remaining_cents INTEGER, due TEXT,
    awaiting_statement INTEGER CHECK(awaiting_statement IN (0,1)),
    PRIMARY KEY(month, bill_id)
);
"""
TABLES = ("household", "plan_accounts", "account_balances", "commitments", "bills",
          "statement_cards", "services", "income", "contributions", "bill_months")


def sync_services(db, ids):
    """Only explicit IDs can carry links through an edited recurring register."""
    active = dict(db.execute("SELECT id, commitment_id FROM services WHERE legacy_position IS NOT NULL"))
    db.execute("UPDATE services SET legacy_position=NULL, archived=1 WHERE legacy_position IS NOT NULL")
    for position, name, amount, frequency, day in db.execute(
            "SELECT position, name, amount_cents, frequency, billing_day FROM recurring ORDER BY position"):
        service = ids.get(position)
        if service is None:
            service, commitment = uuid4().hex, uuid4().hex
            db.execute("INSERT INTO commitments(id) VALUES (?)", (commitment,))
            db.execute("INSERT INTO services(id, commitment_id, name) VALUES (?, ?, ?)",
                       (service, commitment, name))
        elif service in active:
            commitment = active.pop(service)
        else:
            raise ValueError("Unknown or duplicate recurring ID")
        db.execute("UPDATE services SET name=?, legacy_position=?, archived=0 WHERE id=?",
                   (name, position, service))
        db.execute("UPDATE commitments SET amount_cents=?, frequency=?, due_day=? WHERE id=?",
                   (amount, frequency, day, commitment))


def create_tables(db):
    # executescript would commit the caller's upgrade transaction.
    for statement in SCHEMA.strip().rstrip(";").split(";"):
        db.execute(statement)
    sync_services(db, {})


def initialize(db, *, established, demo):
    """Import the active mapping once. The example also appears in older portable backups."""
    if demo:
        db.execute("INSERT INTO household(id, state) VALUES (1, 'demo')")
        return
    profile = settings.load_household()
    example = json.loads(settings.EXAMPLE_PATH.read_text(encoding="utf-8-sig"))
    if profile == example and not established:
        return
    db.execute("INSERT INTO household(id, state) VALUES (1, 'established')")
    if profile != example:
        import_profile(db, profile)
    db.execute("INSERT OR IGNORE INTO plan_accounts(id) SELECT id FROM accounts")


def import_profile(db, profile):
    """Keep the original bill index for legacy history and override keys."""
    monthly = profile["monthly"]
    db.execute("UPDATE household SET first_month=?", (monthly["firstMonth"],))
    for index, bill in enumerate(monthly["bills"]):
        db.execute("""INSERT INTO bills(id, position, legacy_index, name, midmonth, included, carry, exclude_from)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                   (uuid4().hex, index, index, bill["name"], bill["midmonth"], bill["include"],
                    bill["carry"], bill.get("excludeFrom")))
    for position, account in enumerate(profile["accounts"]):
        identifier = account["id"]
        db.execute("INSERT OR IGNORE INTO accounts(id) VALUES (?)", (identifier,))
        db.execute("INSERT INTO plan_accounts(id, position, provider, last_four) VALUES (?, ?, ?, ?)",
                   (identifier, position, account["provider"], account["lastFour"]))
        if account["provider"] != "scotia-bank" and account.get("billIndex") is not None:
            db.execute("""INSERT INTO statement_cards(account_id, bill_id)
                          SELECT ?, id FROM bills WHERE legacy_index=?""", (identifier, account["billIndex"]))
    banks = [account["id"] for account in profile["accounts"] if account["provider"] == "scotia-bank"]
    if len(banks) == 1:
        db.execute("""INSERT INTO account_balances(account_id, as_of, source, amount_cents)
                      SELECT ?, date, 'legacy-bank', amount_cents FROM balances WHERE amount_cents IS NOT NULL""",
                   (banks[0],))
