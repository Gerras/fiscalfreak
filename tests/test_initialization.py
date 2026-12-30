"""Exercise initialization, upgrades and rule editing through the real CLI."""
from contextlib import closing
import json

import pytest

import finance_db
import plan_records
from database import migrations
from migrations.versions import initial, report_options


@pytest.mark.slow
def test_empty_then_demo(household_dir, cli):
    assert "Initialized" in cli("finance_db.py", "init")
    with finance_db.session() as db:
        assert finance_db.is_pristine(db)
        assert db.execute("SELECT count(*) FROM bills").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM plan_accounts").fetchone()[0] == 0
    assert json.loads((household_dir / "reports/summary.json").read_text())["net"] == 0

    cli("finance_db.py", "seed-demo")
    cli("finance_db.py", "seed-demo", error="Demo data requires an empty database")
    cli("finance_db.py", "init", error="finance.db already exists")
    with finance_db.session() as db:
        assert not finance_db.is_pristine(db)
        assert db.execute("SELECT count(*) FROM transactions").fetchone()[0] > 0
        assert db.execute("SELECT state FROM household").fetchone()[0] == "demo"
        assert db.execute("SELECT count(*) FROM bills").fetchone()[0] == 0

    (household_dir / "imports/pending.csv").write_text("unrecognized data")
    original = finance_db.DB.read_bytes()
    assert "Generated reports" in cli("finance_db.py", "reports")
    assert finance_db.DB.read_bytes() == original


@pytest.mark.slow
def test_profile_only_init_preserves_order_and_shared_bills(cli, example_profile):
    profile = json.loads(example_profile.read_text())
    profile["accounts"][0]["id"] = "card-1"
    profile["accounts"][1].update(id="card-2", lastFour="1234", billIndex=0)
    profile["monthly"]["bills"][0]["name"] = "Shared"
    example_profile.write_text(json.dumps(profile))

    cli("finance_db.py", "init")
    with finance_db.session() as db:
        assert not finance_db.is_pristine(db)
        names = [row[0] for row in db.execute("SELECT name FROM bills ORDER BY position")]
        assert names == [bill["name"] for bill in profile["monthly"]["bills"]]
        cards = db.execute("""
            SELECT account_id, name FROM statement_cards JOIN bills ON id=bill_id
            WHERE account_id IN ('card-1','card-2') ORDER BY account_id
        """)
        assert [tuple(row) for row in cards] == [("card-1", "Shared"), ("card-2", "Shared")]


@pytest.fixture
def legacy_v1(household_dir):
    with closing(finance_db.connect(finance_db.DB, "rwc")) as db, db:
        for statement in initial.DDL:
            db.execute(statement)
        db.execute("PRAGMA user_version = 1")
        db.execute("INSERT INTO accounts VALUES ('card')")
        db.execute("INSERT INTO exports VALUES ('test.csv')")
        db.execute("INSERT INTO transactions (id, account, date) VALUES ('t1', 'card', '2026-01-01')")
        db.execute("INSERT INTO transaction_sources VALUES ('t1', 'test.csv')")
        return finance_db.read_ledger(db, with_sources=True)


@pytest.mark.slow
def test_version_one_upgrade_preserves_ledger(legacy_v1, household_dir, cli):
    assert migrations.HEAD in cli("finance_db.py", "upgrade")
    cli("finance_db.py", "upgrade")
    with finance_db.session() as db:
        assert finance_db.read_report_options(db) == finance_db.ReportOptions()
        assert finance_db.read_ledger(db, with_sources=True) == legacy_v1
        assert db.execute("SELECT state FROM household").fetchone()[0] == "established"
        assert db.execute("SELECT id FROM plan_accounts").fetchone()[0] == "card"
    assert len(list((household_dir / "backups").glob("*.db"))) == 1


@pytest.mark.slow
def test_managed_upgrade_backfills_once(household_dir, example_profile, cli):
    profile = json.loads(example_profile.read_text())
    profile["accounts"][-1]["id"] = "bank"
    example_profile.write_text(json.dumps(profile))
    with finance_db.engine_for(finance_db.DB, "rwc").begin() as connection:
        config = migrations._config()
        config.attributes["connection"] = connection
        migrations.command.upgrade(config, report_options.revision)
        db = connection.connection.driver_connection
        db.execute("INSERT INTO balances VALUES ('2026-01-01', 100), ('2026-01-02', NULL)")
        fields = json.dumps(["name", "amount", "frequency", "billing_day", "status", "category"])
        db.execute("""
            INSERT INTO recurring (fields, name, amount_cents, frequency, billing_day, status, category)
            VALUES (?, 'Service', 950, 'monthly', 7, 'active', 'Other')
        """, (fields,))
        db.execute("INSERT INTO rule_revisions VALUES ('recurring', 1)")

    cli("finance_db.py", "upgrade")
    with finance_db.session() as db:
        balances = db.execute("SELECT account_id, as_of, amount_cents FROM account_balances")
        assert [tuple(row) for row in balances] == [("bank", "2026-01-01", 100)]
        service = db.execute("""
            SELECT name, amount_cents, frequency, due_day FROM services JOIN commitments
            ON commitment_id=commitments.id
        """).fetchone()
        assert tuple(service) == ("Service", 950, "monthly", 7)
        assert db.execute("SELECT count(*) FROM bills").fetchone()[0] == 9

    original = finance_db.DB.read_bytes()
    example_profile.unlink()
    cli("finance_db.py", "upgrade")
    assert finance_db.DB.read_bytes() == original
    assert len(list((household_dir / "backups").glob("*.db"))) == 1

    old = household_dir / "old.json"
    old.write_text("[]")
    old.with_suffix(".json.rev").write_text("recurring:1")
    cli("finance_db.py", "import", "recurring", old, error="Stale rules")
    assert finance_db.DB.read_bytes() == original


@pytest.mark.slow
def test_recurring_export_edit_import_rejects_stale_revision(household_dir, cli):
    cli("finance_db.py", "init")
    original = [
        dict(name=name, amount=10, frequency="monthly", status="active", category="Other")
        for name in ("Service A", "Service B")
    ]
    with finance_db.transaction(write=True) as connection:
        finance_db.write_rules(connection, "recurring", original)
        ids = plan_records.service_ids(connection)

    path = household_dir / "edit.json"
    cli("finance_db.py", "export", "recurring", path)
    sidecar = path.with_suffix(".json.rev")
    assert sidecar.read_text() == "recurring:2:ids"
    rows = json.loads(path.read_text())
    assert rows == [dict(rule, id=ids[position]) for position, rule in enumerate(original)]
    rows.reverse()
    rows[0].update(name="Renamed", amount=11)
    path.write_text(json.dumps(rows))
    cli("finance_db.py", "import", "recurring", path)

    with finance_db.transaction() as connection:
        assert plan_records.service_ids(connection) == {0: ids[1], 1: ids[0]}
        db = connection.connection.driver_connection
        assert finance_db.read_rules(db, "recurring") == [
            dict(original[1], name="Renamed", amount=11), original[0],
        ]
    saved = finance_db.DB.read_bytes()
    cli("finance_db.py", "import", "recurring", path, error="Stale rules")
    assert finance_db.DB.read_bytes() == saved
    assert sidecar.read_text() == "recurring:2:ids"

    fresh = household_dir / "fresh.json"
    cli("finance_db.py", "export", "recurring", fresh)
    assert fresh.with_suffix(".json.rev").read_text() == "recurring:3:ids"
    assert json.loads(fresh.read_text()) == rows


@pytest.mark.slow
def test_failed_profile_upgrade_rolls_back(household_dir, cli, monkeypatch):
    with closing(finance_db.connect(finance_db.DB, "rwc")) as db, db:
        for statement in (*initial.DDL, *report_options.DDL):
            db.execute(statement)
        db.execute("PRAGMA user_version = 2")
        db.execute("INSERT INTO savings VALUES (1, 0)")
        db.execute("INSERT INTO rule_revisions VALUES ('recurring', 1), ('merchants', 1)")

    original = finance_db.DB.read_bytes()
    with monkeypatch.context() as missing:
        missing.setenv("FINANCE_PROFILE", str(household_dir / "missing.json"))
        cli("finance_db.py", "upgrade", error="missing.json")
    assert finance_db.DB.read_bytes() == original
    assert len(list((household_dir / "backups").glob("*.db"))) == 1
    cli("finance_db.py", "upgrade")
    with finance_db.session() as db:
        assert finance_db.is_pristine(db)


@pytest.mark.slow
def test_upgrade_rolls_back_and_keeps_snapshot(legacy_v1, household_dir, monkeypatch):
    original = finance_db.DB.read_bytes()
    upgrade = migrations.command.upgrade

    def fail_after_ddl(*args):
        upgrade(*args)
        raise ValueError("Failed migration")

    with monkeypatch.context() as failure:
        failure.setattr(migrations.command, "upgrade", fail_after_ddl)
        with pytest.raises(ValueError, match="Failed migration"):
            finance_db.upgrade()
    assert finance_db.DB.read_bytes() == original
    snapshots = list((household_dir / "backups").glob("*.db"))
    assert len(snapshots) == 1
    with closing(finance_db.connect(snapshots[0], "ro")) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0] == 1
        assert not migrations.is_current(db)
        assert finance_db.read_ledger(db, with_sources=True) == legacy_v1

    assert finance_db.upgrade() == migrations.HEAD
    assert finance_db.upgrade() == migrations.HEAD
    assert len(list((household_dir / "backups").glob("*.db"))) == 2
