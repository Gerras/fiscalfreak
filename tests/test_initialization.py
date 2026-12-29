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
from settings import EXAMPLE_PATH, ROOT


class InitializationTests(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.data = Path(work.name) / "isolated data"
        self.db = self.data / "finance.db"
        self.env = dict(os.environ, DATA_DIR=str(self.data), FINANCE_PROFILE=str(EXAMPLE_PATH))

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

    def test_version_one_upgrade_preserves_ledger(self):
        self.cli("seed-demo")
        with closing(finance_db.connect(self.db)) as db, db:
            for table in reversed(finance_db.plan_records.TABLES):
                db.execute(f"DROP TABLE {table}")
            db.execute("DROP TABLE report_options")
            db.execute("PRAGMA user_version = 1")
            before = finance_db.read_ledger(db, with_sources=True)
        self.cli("upgrade")
        self.cli("upgrade")
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertEqual(finance_db.read_report_options(db), finance_db.ReportOptions())
            self.assertEqual(finance_db.read_ledger(db, with_sources=True), before)
            self.assertEqual(db.execute("SELECT state FROM household").fetchone()[0], "demo")
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 1)

    def test_recurring_ids_survive_rename_and_reorder(self):
        self.cli("init")
        with closing(finance_db.connect(self.db)) as db, db:
            finance_db.write_rules(db, "recurring", [
                dict(name=name, amount=10, frequency="monthly", status="active", category="Other")
                for name in ("Service A", "Service B")
            ])
        path = self.data / "edit.json"
        self.cli("export", "recurring", path)
        rows = json.loads(path.read_text())
        rows.reverse()
        rows[0]["name"] = "Renamed"
        path.write_text(json.dumps(rows))
        self.cli("import", "recurring", path)
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertEqual([tuple(row) for row in db.execute(
                "SELECT id, name FROM services ORDER BY legacy_position"
            )], [(row["id"], row["name"]) for row in rows])
        self.cli("import", "recurring", path, success=False)

    def test_failed_profile_upgrade_rolls_back_v3(self):
        self.cli("init")
        with closing(finance_db.connect(self.db)) as db, db:
            for table in reversed(finance_db.plan_records.TABLES):
                db.execute(f"DROP TABLE {table}")
            db.execute("PRAGMA user_version = 2")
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
        self.cli("init")
        self.enterContext(patch.object(finance_db, "DB", self.db))
        self.enterContext(patch.object(finance_db, "DATA_DIR", self.data))
        current = finance_db.VERSION
        target = current + 1
        self.enterContext(patch.object(finance_db, "VERSION", target))

        def bad_step(db):
            db.execute("CREATE TABLE example (id INTEGER)")
            raise ValueError("Failed migration")

        with patch.object(finance_db, "MIGRATIONS", {target: bad_step}):
            with self.assertRaisesRegex(ValueError, "Failed migration"):
                finance_db.upgrade()
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], current)
            self.assertIsNone(db.execute("SELECT name FROM sqlite_master WHERE name='example'").fetchone())
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 1)
        with patch.object(finance_db, "MIGRATIONS", {target: lambda db: db.execute("CREATE TABLE example (id INTEGER)")}):
            self.assertEqual(finance_db.upgrade(), target)
            self.assertEqual(finance_db.upgrade(), target)
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 2)
