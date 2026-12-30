"""Exercise legacy adoption and portable restore with disposable households."""
from contextlib import closing
import json
import sqlite3

import pytest

import finance_db
import portable_backup as archive
from database.migrations import HEAD
from migrations.versions import initial, report_options

pytestmark = pytest.mark.slow


def create_legacy(path, version=2):
    """Use the original v2 schema even after later revisions add new tables."""
    path.parent.mkdir(exist_ok=True)
    with closing(sqlite3.connect(path)) as db, db:
        for statement in (*initial.DDL, *report_options.DDL):
            db.execute(statement)
        db.execute(f"PRAGMA user_version = {version}")


def household_data(db):
    return (
        finance_db.read_ledger(db, with_sources=True),
        finance_db.read_report_options(db),
        finance_db.read_rules(db, "merchants"),
        finance_db.read_monthly(db),
        finance_db.read_plans(db),
        finance_db.read_savings(db),
    )


@pytest.fixture
def legacy_archive(cli, tmp_path, example_profile, monkeypatch):
    cli("finance_db.py", "init")
    monkeypatch.setattr(archive, "HOUSEHOLD_PATH", tmp_path / "household.local.json")
    source = tmp_path / "source"
    path = source / "finance.db"
    create_legacy(path)
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript("""
            INSERT INTO accounts VALUES ('card');
            INSERT INTO exports VALUES ('sample.csv');
            INSERT INTO source_rows VALUES
                ('sample.csv', 0, 'card', '2026-05-20', 'Market', 1250, 'pending', 'expense');
            INSERT INTO transactions VALUES
                ('purchase', 'card', '2026-05-20', 'Market', 1250, 'pending', 'expense',
                 'Market', 'Groceries', 1, '', NULL, '', 0, '2026-05');
            INSERT INTO transaction_sources VALUES ('purchase', 'sample.csv');
            INSERT INTO report_options VALUES (1, '2026-05-01', '2026-05-31', 17, 1, '2026-05-31');
            INSERT INTO rule_revisions VALUES ('merchants', 2), ('recurring', 1);
            INSERT INTO merchant_rules (position, fields, pattern, category)
                VALUES (0, '["pattern", "category"]', 'Market', 'Groceries');
            INSERT INTO savings VALUES (1, 3);
            INSERT INTO savings_entries VALUES ('accounts', 0, 'Cash', 25000);
        """)
        finance_db.write_plan(db, "2027-03", 3, {"remaining-0": 0, "amount-0": 15000})
        finance_db.write_monthly(db, dict(
            asOf="2027-03-10", cash=40000, reserve=0,
            remaining=[None] * 9, history={"2027-02": [None] * 10},
        ))

    with closing(finance_db.connect(path, "ro")) as db:
        expected = household_data(db)
    with monkeypatch.context() as original:
        original.setattr(finance_db, "DB", path)
        original.setattr(archive, "DATA_DIR", source)
        original.setattr(archive, "HOUSEHOLD_PATH", example_profile)
        backup = archive.pack(tmp_path / "legacy.hfb", password="test")
    return backup, expected


def test_restore_v2_preserves_data_and_report_selection(legacy_archive, household_dir):
    backup, expected = legacy_archive
    archive.restore(backup, password="test")
    summary = json.loads((household_dir / "reports/summary.json").read_text(encoding="utf-8"))
    assert summary["cycle_day"] == 17
    assert summary["net"] == 1250
    with finance_db.session() as db:
        assert household_data(db) == expected
        assert not finance_db.is_pristine(db)
        assert db.execute("SELECT state FROM household").fetchone()[0] == "established"
        assert db.execute("SELECT id FROM plan_accounts").fetchone()[0] == "card"
        assert db.execute("SELECT count(*) FROM bills").fetchone()[0] == 0

    original = finance_db.DB.read_bytes()
    finance_db.upgrade()
    assert finance_db.DB.read_bytes() == original
    with finance_db.session() as db:
        assert household_data(db) == expected
    with closing(sqlite3.connect(finance_db.DB)) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (0,)
        assert db.execute("SELECT version_num FROM alembic_version").fetchall() == [(HEAD,)]


@pytest.mark.parametrize("version, missing_table, error", [
    pytest.param(2, True, "Invalid legacy database schema", id="missing-report-options"),
    pytest.param(3, False, "Unsupported database version 3", id="future-version"),
])
def test_invalid_legacy_databases_are_never_stamped(household_dir, version, missing_table, error):
    create_legacy(finance_db.DB, version)
    if missing_table:
        with closing(sqlite3.connect(finance_db.DB)) as db, db:
            db.execute("DROP TABLE report_options")

    before = finance_db.DB.read_bytes()
    with pytest.raises(ValueError, match=error):
        finance_db.upgrade()
    assert finance_db.DB.read_bytes() == before


def test_unknown_revision_cannot_be_opened_or_replaced(legacy_archive):
    backup, _ = legacy_archive
    with closing(sqlite3.connect(finance_db.DB)) as db, db:
        db.execute("UPDATE alembic_version SET version_num = 'future_revision'")
    before = finance_db.DB.read_bytes()

    with pytest.raises(ValueError, match="Unsupported database revision"), finance_db.session():
        pytest.fail("Unknown revision opened")
    with pytest.raises(ValueError, match="Unsupported database revision"):
        finance_db.upgrade()
    with pytest.raises(ValueError, match="Unsupported database revision"):
        archive.restore(backup, password="test")
    assert finance_db.DB.read_bytes() == before
    assert not archive.HOUSEHOLD_PATH.exists()
