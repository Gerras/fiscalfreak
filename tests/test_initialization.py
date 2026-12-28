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

    def test_upgrade_rolls_back_and_keeps_snapshot(self):
        self.cli("init")
        self.enterContext(patch.object(finance_db, "DB", self.db))
        self.enterContext(patch.object(finance_db, "DATA_DIR", self.data))
        self.enterContext(patch.object(finance_db, "VERSION", 2))

        def bad_step(db):
            db.execute("CREATE TABLE example (id INTEGER)")
            raise ValueError("Failed migration")

        with patch.object(finance_db, "MIGRATIONS", {2: bad_step}):
            with self.assertRaisesRegex(ValueError, "Failed migration"):
                finance_db.upgrade()
        with closing(finance_db.connect(self.db, "ro")) as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 1)
            self.assertIsNone(db.execute("SELECT name FROM sqlite_master WHERE name='example'").fetchone())
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 1)
        with patch.object(finance_db, "MIGRATIONS", {2: lambda db: db.execute("CREATE TABLE example (id INTEGER)")}):
            self.assertEqual(finance_db.upgrade(), 2)
            self.assertEqual(finance_db.upgrade(), 2)
        self.assertEqual(len(list((self.data / "backups").glob("*.db"))), 2)
