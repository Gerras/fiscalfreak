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

    def cli(self, action, *, success=True):
        result = subprocess.run([sys.executable, "-B", "finance_db.py", action],
                                cwd=ROOT, env=self.env, capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, success, result.stderr)

    def test_empty_then_demo(self):
        self.cli("init")
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertTrue(finance_db.is_pristine(db))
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

    def test_version_one_upgrade_preserves_ledger(self):
        self.cli("seed-demo")
        with closing(finance_db.connect(self.db)) as db, db:
            db.execute("DROP TABLE report_options")
            db.execute("PRAGMA user_version = 1")
            before = finance_db.read_ledger(db, with_sources=True)
        self.cli("upgrade")
        self.cli("upgrade")
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertEqual(finance_db.read_report_options(db), finance_db.ReportOptions())
            self.assertEqual(finance_db.read_ledger(db, with_sources=True), before)
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 1)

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
