"""Exercise legacy adoption and portable restore with disposable households."""
from contextlib import closing
import json
import sqlite3

import pytest

import analyze
import finance_db
import monthly
import portable_backup as archive
from database.migrations import HEAD, verify_revision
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
        finance_db.read_rules(db, "recurring"),
        list(db.execute("SELECT * FROM rule_revisions ORDER BY name")),
        finance_db.read_monthly(db),
        finance_db.read_plans(db),
        finance_db.read_savings(db),
        list(db.execute("SELECT * FROM monthly_payments")),
        list(db.execute("SELECT * FROM balances ORDER BY date")),
        list(db.execute("SELECT source, card, due, amount_cents FROM statements ORDER BY source")),
        analyze.read_report(db)[0],
    )


@pytest.fixture
def legacy_source(tmp_path):
    path = tmp_path / "source/finance.db"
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
                VALUES (0, '["pattern", "category"]', 'Market', 'Groceries'),
                       (1, '["pattern", "category"]', '.*', 'Other');
            INSERT INTO recurring (position, fields, name, amount_cents, frequency, billing_day, status, category)
                VALUES (0, '["name","amount","frequency","billing_day","status","category"]',
                        'Music', 950, 'monthly', 12, 'active', 'Other');
            INSERT INTO savings VALUES (1, 3);
            INSERT INTO savings_entries VALUES ('accounts', 0, 'Cash', 25000),
                                                ('allocations', 0, 'Travel', 5000);
            INSERT INTO balances VALUES ('2027-02-12', 35000), ('2027-03-10', 40000);
            INSERT INTO statements (source, card, due, amount_cents)
                VALUES ('sample.pdf', 'Shared card', '2027-03-19', 1250);
            INSERT INTO monthly_payments VALUES (1, '2027-01', 'Confirmed');
        """)
        finance_db.write_plan(db, "2027-02", 2, {"include-0": False})
        finance_db.write_plan(db, "2027-03", 3, {"remaining-0": 0, "amount-0": 15000, "reserve": 5000})
        finance_db.write_monthly(db, dict(
            asOf="2027-03-10", cash=40000, reserve=0,
            remaining=[0, None], history={
                "2027-01": [14000, 1000, 15000],
                "2027-02": [14000, None, 14000],
                "2027-03": [14000, None, 14000],
            },
        ))

    with closing(finance_db.connect(path, "ro")) as db:
        expected = household_data(db)
    return path, expected


def write_active_profile(example_profile):
    profile = {
        "accounts": [
            {"id": "card", "provider": "bmo", "lastFour": "1234", "billIndex": 1},
            {"id": "other", "provider": "rogers", "lastFour": "1234", "billIndex": 1},
            {"id": "bank", "provider": "scotia-bank", "lastFour": "5678"},
        ],
        "monthly": {"firstMonth": "2027-01", "bills": [
            {"name": "Rent", "midmonth": True, "include": True, "carry": True},
            {"name": "Shared card", "midmonth": False, "include": True, "carry": False},
        ]},
    }
    example_profile.write_text(json.dumps(profile), encoding="utf-8")


@pytest.fixture
def pack_legacy(legacy_source, cli, tmp_path, example_profile, monkeypatch):
    cli("finance_db.py", "init")
    monkeypatch.setattr(archive, "HOUSEHOLD_PATH", tmp_path / "household.local.json")
    path, expected = legacy_source

    def pack():
        with monkeypatch.context() as original:
            original.setattr(finance_db, "DB", path)
            original.setattr(archive, "DATA_DIR", path.parent)
            original.setattr(archive, "HOUSEHOLD_PATH", example_profile)
            backup = archive.pack(tmp_path / "legacy.hfb", password="test")
        return backup, expected

    return pack


def assert_active_profile(expected):
    with finance_db.transaction() as connection:
        db = connection.connection.driver_connection
        assert household_data(db) == expected
        assert db.execute("SELECT state FROM household").fetchone()[0] == "established"
        assert [row[0] for row in db.execute("SELECT id FROM plan_accounts ORDER BY position")] == [
            "card", "other", "bank",
        ]
        links = db.execute("""
            SELECT account_id, name FROM statement_cards JOIN bills ON bill_id = id ORDER BY account_id
        """)
        assert [tuple(row) for row in links] == [("card", "Shared card"), ("other", "Shared card")]
        balances = db.execute("SELECT account_id, as_of, amount_cents FROM account_balances ORDER BY as_of")
        assert [tuple(row) for row in balances] == [
            ("bank", "2027-02-12", 35000), ("bank", "2027-03-10", 40000),
        ]
        snapshot = monthly.planner_snapshot(connection)
        assert snapshot["names"] == ["Rent", "Shared card"]
        assert [bill["index"] for bill in snapshot["billDefaults"]] == [0, 1]
        assert snapshot["paidThrough"] == "2027-01"
        assert snapshot["remaining"] == [0, None]
        assert snapshot["statements"] == [{"card": "Shared card", "due": "2027-03-19", "amount": 1250}]
        assert db.execute("SELECT bill_id FROM statements").fetchone()[0] is None
        assert finance_db.read_plans(db)["2027-03"] == {
            "revision": 3, "plan": {"remaining-0": 0, "amount-0": 15000, "reserve": 5000},
        }
        assert finance_db.read_plans(db)["2027-02"]["plan"] == {"include-0": False}
        report = analyze.read_report(db)[0]
        assert report["net"] == 1250
        assert report["forecast"]["monthly"] == 950
        return snapshot


def test_statement_upgrade_keeps_legacy_evidence_unlinked_and_tracks_bill_renames(legacy_source, monkeypatch):
    path, _ = legacy_source
    monkeypatch.setattr(finance_db, "DB", path)
    monkeypatch.setattr(finance_db, "DATA_DIR", path.parent)
    assert finance_db.upgrade() == HEAD
    with finance_db.session(write=True) as db:
        db.execute("""
            INSERT INTO bills (id, position, name)
            VALUES ('first', 0, 'Shared card'), ('second', 1, 'Shared card')
        """)
        db.execute("""
            INSERT INTO statements (source, card, due, amount_cents, bill_id)
            VALUES ('new.pdf', 'Shared card', '2027-04-18', 2500, 'second')
        """)
        db.execute("UPDATE bills SET name='Travel' WHERE id='second'")
        with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"):
            db.execute("UPDATE statements SET bill_id='missing'")
    with finance_db.session() as db:
        rows = db.execute("""
            SELECT source, card, due, amount_cents, bill_id, bills.name
            FROM statements LEFT JOIN bills ON bill_id=bills.id ORDER BY source
        """)
        assert [tuple(row) for row in rows] == [
            ("new.pdf", "Shared card", "2027-04-18", 2500, "second", "Travel"),
            ("sample.pdf", "Shared card", "2027-03-19", 1250, None, None),
        ]


def test_active_profile_upgrade_preserves_monthly_links_and_recoverable_snapshot(
        legacy_source, example_profile, monkeypatch):
    write_active_profile(example_profile)
    path, expected = legacy_source
    monkeypatch.setattr(finance_db, "DB", path)
    monkeypatch.setattr(finance_db, "DATA_DIR", path.parent)
    assert finance_db.upgrade() == HEAD
    snapshot = assert_active_profile(expected)

    original = path.read_bytes()
    assert finance_db.upgrade() == HEAD
    assert path.read_bytes() == original
    backup, = (path.parent / "backups").glob("*.db")
    with closing(finance_db.connect(backup, "ro")) as db:
        finance_db.verify_database(db)
        assert verify_revision(db) == report_options.revision
        assert household_data(db) == expected
    monkeypatch.setattr(finance_db, "DB", backup)
    assert finance_db.upgrade() == HEAD
    with finance_db.transaction() as connection:
        assert monthly.planner_snapshot(connection) == snapshot
        assert household_data(connection.connection.driver_connection) == expected


@pytest.mark.parametrize("active_profile", [
    pytest.param(False, id="example-profile"),
    pytest.param(True, id="active-profile"),
])
def test_restore_v2_preserves_data_and_report_selection(
        pack_legacy, household_dir, example_profile, active_profile):
    if active_profile:
        write_active_profile(example_profile)
    backup, expected = pack_legacy()
    archive.restore(backup, password="test")
    summary = json.loads((household_dir / "reports/summary.json").read_text(encoding="utf-8"))
    assert summary["cycle_day"] == 17
    assert summary["net"] == 1250
    assert archive.HOUSEHOLD_PATH.read_bytes() == example_profile.read_bytes()
    with finance_db.session() as db:
        assert household_data(db) == expected
        assert not finance_db.is_pristine(db)
        assert db.execute("SELECT state FROM household").fetchone()[0] == "established"
        if not active_profile:
            assert db.execute("SELECT id FROM plan_accounts").fetchone()[0] == "card"
            assert db.execute("SELECT count(*) FROM bills").fetchone()[0] == 0
    if active_profile:
        assert_active_profile(expected)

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


def test_unknown_revision_cannot_be_opened_or_replaced(pack_legacy):
    backup, _ = pack_legacy()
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
