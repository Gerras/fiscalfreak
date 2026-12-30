"""Exercise the real migration and intake entry points with disposable data."""
import csv
from contextlib import closing
import json
import sqlite3

import pytest

pytestmark = pytest.mark.slow

HEADER = "date,account,merchant,amount,status,kind\n"


@pytest.fixture
def migrated_data(household_dir, cli):
    data = household_dir
    config = data / "config"
    config.mkdir(parents=True)
    config_data = {
        "merchants": [
            {"pattern": "^shop$", "amount": 1.25, "category": "Groceries", "merchant": "Market"},
            {"pattern": "shop", "category": "Shopping"},
        ],
        "recurring": [
            {"name": "Service", "amount": 5.55, "frequency": "monthly", "billing_day": None,
             "category": "Subscriptions", "status": "active"}
        ],
        "savings": {
            "revision": 4, "plan": {"accounts": [{"name": "Cash", "amount": 135}],
                                    "allocations": [{"name": "Books", "amount": 16}]},
        },
        "monthly_plans": {"2026-11": {"revision": 2, "plan": {"cash": 200, "midmonth-0": False}}},
        "monthly_payments": {"paidThrough": "2026-10", "note": "Confirmed"},
        "monthly_history": {
            "asOf": "2026-11-30", "cash": 300, "reserve": 100,
            "remaining": [None] * 9, "history": {"2026-11": [None] * 9 + [0]},
        },
    }
    for key, obj in config_data.items():
        (config / f"{key}.json").write_text(json.dumps(obj), encoding="utf-8")
    (data / "imports").mkdir()
    (data / "imports/first.csv").write_text(
        HEADER + "2026-11-01,card,shop,1.25,pending,expense\n"
        "2026-11-02,card,shop,2.30,posted,expense\n", encoding="utf-8",
    )
    assert "Created" in cli("finance_db.py", "migrate")
    return data


def ledger(data):
    with (data / "reports/ledger.csv").open(encoding="utf-8-sig") as stream:
        return list(csv.DictReader(stream))


def test_refresh_preserves_identity_and_uses_migrated_rules(migrated_data, cli):
    db_path = migrated_data / "finance.db"
    assert db_path.is_file()
    (migrated_data / "config/merchants.json").write_text("[]", encoding="utf-8")
    assert "2 normalized transactions" in cli("analyze.py")
    assert not (migrated_data / "reports/dashboard.html").exists()
    before = ledger(migrated_data)
    assert [row["category"] for row in before] == ["Groceries", "Shopping"]

    (migrated_data / "imports/second.csv").write_text(
        HEADER + "2026-11-01,card,shop,1.25,posted,expense\n", encoding="utf-8",
    )
    cli("analyze.py", "--start", "2026-11-02")
    filtered = ledger(migrated_data)
    assert len(filtered) == 1
    cli("analyze.py", "--output", str(migrated_data.parent / "separate"))
    cli("finance_db.py", "reports")
    assert ledger(migrated_data) == filtered

    cli("analyze.py")
    after = ledger(migrated_data)
    assert [row["id"] for row in before] == [row["id"] for row in after]
    assert after[0]["status"] == "posted"
    assert after[0]["sources"] == "first.csv; second.csv"
    assert after[0]["amount_cad"] == "1.25"
    assert after[0]["merchant"] == "Market"
    with closing(sqlite3.connect(db_path)) as db:
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []


def test_bad_input_and_repeated_migration_preserve_data(migrated_data, cli):
    cli("analyze.py")
    before = ledger(migrated_data)
    original = (migrated_data / "finance.db").read_bytes()
    cli("finance_db.py", "migrate", error="finance.db already exists")
    assert (migrated_data / "finance.db").read_bytes() == original

    bad = migrated_data / "imports/invalid.csv"
    bad.write_text("unsupported,layout\n1,2\n", encoding="utf-8")
    cli("analyze.py", error="invalid.csv")
    assert (migrated_data / "finance.db").read_bytes() == original
    bad.unlink()
    cli("analyze.py")
    assert ledger(migrated_data) == before
