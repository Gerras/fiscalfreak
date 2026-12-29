"""Exercise the portable commands in a disposable directory outside the project."""
from contextlib import closing
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import finance_db
from database import migrations
from migrations.versions import initial, report_options
from settings import EXAMPLE_PATH, ROOT


class InitializationTests(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.data = Path(work.name) / "isolated data"
        self.db = self.data / "finance.db"
        self.env = dict(os.environ, DATA_DIR=str(self.data), FINANCE_PROFILE=str(EXAMPLE_PATH))
        self.enterContext(patch("settings.HOUSEHOLD_PATH", EXAMPLE_PATH))

    def cli(self, *args, success=True):
        result = subprocess.run([sys.executable, "-B", "finance_db.py", *args],
                                cwd=ROOT, env=self.env, capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, success, result.stderr)

    def test_empty_then_demo(self):
        self.cli("init")
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertTrue(finance_db.is_pristine(db))
            self.assertEqual(db.execute("SELECT count(*) FROM bills").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM plan_accounts").fetchone()[0], 0)
        self.assertEqual(json.loads((self.data / "reports/summary.json").read_text())["net"], 0)
        self.cli("seed-demo")
        self.cli("seed-demo", success=False)
        self.cli("init", success=False)
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertFalse(finance_db.is_pristine(db))
            self.assertGreater(db.execute("SELECT count(*) FROM transactions").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT state FROM household").fetchone()[0], "demo")
            self.assertEqual(db.execute("SELECT count(*) FROM bills").fetchone()[0], 0)
        (self.data / "imports/pending.csv").write_text("unrecognized data")
        original = self.db.read_bytes()
        self.cli("reports")
        self.assertEqual(self.db.read_bytes(), original)

    def test_profile_only_init_preserves_order_and_shared_bills(self):
        profile = json.loads(EXAMPLE_PATH.read_text())
        profile["accounts"][0]["id"] = "card-1"
        profile["accounts"][1].update(id="card-2", lastFour="1234", billIndex=0)
        profile["monthly"]["bills"][0]["name"] = "Shared"
        path = self.data.parent / "household.json"
        path.write_text(json.dumps(profile))
        self.env["FINANCE_PROFILE"] = str(path)
        self.cli("init")
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertFalse(finance_db.is_pristine(db))
            self.assertEqual([row[0] for row in db.execute("SELECT name FROM bills ORDER BY position")],
                             [bill["name"] for bill in profile["monthly"]["bills"]])
            self.assertEqual([tuple(row) for row in db.execute("""
                SELECT account_id, name FROM statement_cards JOIN bills ON id=bill_id
                WHERE account_id IN ('card-1','card-2') ORDER BY account_id
            """)], [("card-1", "Shared"), ("card-2", "Shared")])

    def create_legacy_v1(self):
        self.data.mkdir()
        with closing(finance_db.connect(self.db, "rwc")) as db, db:
            for statement in initial.DDL:
                db.execute(statement)
            db.execute("PRAGMA user_version = 1")
            db.execute("INSERT INTO accounts VALUES ('card')")
            db.execute("INSERT INTO exports VALUES ('test.csv')")
            db.execute("INSERT INTO transactions (id, account, date) VALUES ('t1', 'card', '2026-01-01')")
            db.execute("INSERT INTO transaction_sources VALUES ('t1', 'test.csv')")
            return finance_db.read_ledger(db, with_sources=True)

    def test_version_one_upgrade_preserves_ledger(self):
        before = self.create_legacy_v1()
        self.cli("upgrade")
        self.cli("upgrade")
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertEqual(finance_db.read_report_options(db), finance_db.ReportOptions())
            self.assertEqual(finance_db.read_ledger(db, with_sources=True), before)
            self.assertEqual(db.execute("SELECT state FROM household").fetchone()[0], "established")
            self.assertEqual(db.execute("SELECT id FROM plan_accounts").fetchone()[0], "card")
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 1)

    def test_managed_upgrade_backfills_once(self):
        profile = json.loads(EXAMPLE_PATH.read_text())
        profile["accounts"][-1]["id"] = "bank"
        path = self.data.parent / "household.json"
        path.write_text(json.dumps(profile))
        self.env["FINANCE_PROFILE"] = str(path)
        self.data.mkdir()
        self.enterContext(patch.object(finance_db, "DB", self.db))
        with finance_db.engine_for(self.db, "rwc").begin() as connection:
            config = migrations._config()
            config.attributes["connection"] = connection
            migrations.command.upgrade(config, report_options.revision)
            db = connection.connection.driver_connection
            db.execute("INSERT INTO balances VALUES ('2026-01-01', 100), ('2026-01-02', NULL)")
            fields = json.dumps(["name", "amount", "frequency", "billing_day", "status", "category"])
            db.execute("INSERT INTO recurring (fields, name, amount_cents, frequency, billing_day, "
                       "status, category) VALUES (?, 'Service', 950, 'monthly', 7, 'active', 'Other')",
                       (fields,))
            db.execute("INSERT INTO rule_revisions VALUES ('recurring', 1)")
        self.cli("upgrade")
        with finance_db.session() as db:
            self.assertEqual([tuple(row) for row in db.execute(
                "SELECT account_id, as_of, amount_cents FROM account_balances"
            )], [("bank", "2026-01-01", 100)])
            self.assertEqual(tuple(db.execute(
                "SELECT name, amount_cents, frequency, due_day FROM services JOIN commitments "
                "ON commitment_id=commitments.id"
            ).fetchone()), ("Service", 950, "monthly", 7))
            self.assertEqual(db.execute("SELECT count(*) FROM bills").fetchone()[0], 9)
        original = self.db.read_bytes()
        path.unlink()
        self.cli("upgrade")
        self.assertEqual(self.db.read_bytes(), original)
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 1)
        old = self.data / "old.json"
        old.write_text("[]")
        old.with_suffix(".json.rev").write_text("recurring:1")
        self.cli("import", "recurring", old, success=False)
        self.assertEqual(self.db.read_bytes(), original)

    def test_recurring_ids_survive_rename_and_reorder(self):
        self.cli("init")
        with finance_db.engine_for(self.db).begin() as connection:
            finance_db.write_rules(connection, "recurring", [
                dict(name=name, amount=10, frequency="monthly", status="active", category="Other")
                for name in ("Service A", "Service B")
            ])
        path = self.data / "edit.json"
        self.cli("export", "recurring", path)
        rows = json.loads(path.read_text())
        with closing(finance_db.connect(self.db, "ro")) as db:
            commitments = dict(db.execute("SELECT id, commitment_id FROM services"))
        original = self.db.read_bytes()
        for invalid in (rows[0]["id"], "unknown"):
            path.write_text(json.dumps([rows[0], dict(rows[1], id=invalid)]))
            self.cli("import", "recurring", path, success=False)
            self.assertEqual(self.db.read_bytes(), original)
        rows.reverse()
        rows[0]["name"] = "Renamed"
        rows[0]["amount"] = 11
        path.write_text(json.dumps(rows))
        self.cli("import", "recurring", path)
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertEqual([tuple(row) for row in db.execute(
                "SELECT id, name FROM services ORDER BY legacy_position"
            )], [(row["id"], row["name"]) for row in rows])
            self.assertEqual(dict(db.execute("SELECT id, commitment_id FROM services")), commitments)
            self.assertEqual(db.execute("SELECT amount_cents FROM commitments WHERE id=?",
                                        (commitments[rows[0]["id"]],)).fetchone()[0], 1100)
            self.assertNotIn("id", finance_db.read_rules(db, "recurring")[0])
        self.cli("import", "recurring", path, success=False)
        path = self.data / "fresh.json"
        self.cli("export", "recurring", path)
        path.write_text(json.dumps([rows[0], dict(rows[1], name="New", id=None)]))
        self.cli("import", "recurring", path, success=False)
        del rows[1]["id"]
        path.write_text(json.dumps(rows))
        self.cli("import", "recurring", path)
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM services WHERE archived=1").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM services").fetchone()[0], 3)

    def test_failed_profile_upgrade_rolls_back(self):
        self.data.mkdir()
        with closing(finance_db.connect(self.db, "rwc")) as db, db:
            for statement in (*initial.DDL, *report_options.DDL):
                db.execute(statement)
            db.execute("PRAGMA user_version = 2")
            db.execute("INSERT INTO savings VALUES (1, 0)")
            db.execute("INSERT INTO rule_revisions VALUES ('recurring', 1), ('merchants', 1)")
        original = self.db.read_bytes()
        self.env["FINANCE_PROFILE"] = str(self.data / "missing.json")
        self.cli("upgrade", success=False)
        self.assertEqual(self.db.read_bytes(), original)
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 1)
        self.env["FINANCE_PROFILE"] = str(EXAMPLE_PATH)
        self.cli("upgrade")
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertTrue(finance_db.is_pristine(db))

    def test_upgrade_rolls_back_and_keeps_snapshot(self):
        self.create_legacy_v1()
        original = self.db.read_bytes()
        self.enterContext(patch.object(finance_db, "DB", self.db))
        self.enterContext(patch.object(finance_db, "DATA_DIR", self.data))
        upgrade = migrations.command.upgrade

        def fail_after_ddl(*args):
            upgrade(*args)
            raise ValueError("Failed migration")

        with patch.object(migrations.command, "upgrade", fail_after_ddl):
            with self.assertRaisesRegex(ValueError, "Failed migration"):
                finance_db.upgrade()
        self.assertEqual(self.db.read_bytes(), original)
        snapshots = list((self.data / "backups").glob("*.db"))
        self.assertEqual(len(snapshots), 1)
        with closing(finance_db.connect(snapshots[0], "ro")) as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 1)
            self.assertFalse(migrations.is_current(db))
        self.assertEqual(finance_db.upgrade(), migrations.HEAD)
        self.assertEqual(finance_db.upgrade(), migrations.HEAD)
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 2)
