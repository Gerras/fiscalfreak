"""Exercise the real migration and intake entry points with disposable data."""
import csv
from contextlib import closing
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest


class MigrationTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        project = Path(__file__).resolve().parents[1]
        for source in project.glob("*.py"):
            shutil.copy2(source, self.root)
        shutil.copytree(project / "database", self.root / "database")
        shutil.copytree(project / "migrations", self.root / "migrations")
        shutil.copy2(project / "alembic.ini", self.root)
        (self.root / "config").mkdir()
        shutil.copy2(project / "config/household.example.json", self.root / "config")
        config = self.root / "data/config"
        config.parent.mkdir()
        config.mkdir()
        self.imports = self.root / "data/imports"
        self.imports.mkdir()
        self.db = self.root / "data/finance.db"
        self.rules = [
            {"pattern": "^shop$", "amount": 1.25, "category": "Groceries", "merchant": "Market"},
            {"pattern": "shop", "category": "Shopping"},
        ]
        config_data = {
            "merchants": self.rules,
            "recurring": [
                {"name": "Service", "amount": 5.55, "frequency": "monthly", "billing_day": None,
                 "category": "Subscriptions", "status": "active"}
            ],
            "savings": {"revision": 4, "plan": {"accounts": [{"name": "Cash", "amount": 135}],
                                                "allocations": [{"name": "Books", "amount": 16}]}},
            "monthly_plans": {"2026-11": {"revision": 2, "plan": {"cash": 200, "midmonth-0": False}}},
            "monthly_payments": {"paidThrough": "2026-10", "note": "Confirmed"},
            "monthly_history": {"asOf": "2026-11-30", "cash": 300, "reserve": 100,
                                "remaining": [None] * 9, "history": {"2026-11": [None] * 9 + [0]}},
        }
        for key, obj in config_data.items():
            (config / (key + ".json")).write_text(json.dumps(obj), encoding="utf-8")
        self.header = "date,account,merchant,amount,status,kind\n"
        (self.imports / "first.csv").write_text(
            self.header + "2026-11-01,card,shop,1.25,pending,expense\n"
            "2026-11-02,card,shop,2.30,posted,expense\n", encoding="utf-8")
        self.cli("finance_db.py", "migrate")

    def cli(self, *args, success=True):
        env = dict(os.environ, DATA_DIR=str(self.root / "data"),
                   FINANCE_PROFILE=str(self.root / "config/household.example.json"))
        result = subprocess.run([sys.executable, "-B", *args], cwd=self.root, env=env,
                                capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, success, result.stderr or result.stdout)

    def ledger(self):
        with (self.root / "data/reports/ledger.csv").open(encoding="utf-8-sig") as stream:
            return list(csv.DictReader(stream))

    def test_refresh_preserves_identity_and_uses_migrated_rules(self):
        self.assertTrue(self.db.is_file())
        (self.root / "data/config/merchants.json").write_text("[]", encoding="utf-8")
        self.cli("analyze.py")
        self.assertFalse((self.root / "data/reports/dashboard.html").exists())
        before = self.ledger()
        self.assertEqual([r["category"] for r in before], ["Groceries", "Shopping"])
        (self.imports / "second.csv").write_text(
            self.header + "2026-11-01,card,shop,1.25,posted,expense\n", encoding="utf-8")
        self.cli("analyze.py", "--start", "2026-11-02")
        filtered = self.ledger()
        self.assertEqual(len(filtered), 1)
        self.cli("analyze.py", "--output", str(self.root / "separate"))
        self.cli("finance_db.py", "reports")
        self.assertEqual(self.ledger(), filtered)
        self.cli("analyze.py")
        after = self.ledger()
        self.assertEqual([r["id"] for r in before], [r["id"] for r in after])
        self.assertEqual(after[0]["status"], "posted")
        self.assertEqual(after[0]["sources"], "first.csv; second.csv")
        self.assertEqual(after[0]["amount_cad"], "1.25")
        self.assertEqual(after[0]["merchant"], "Market")
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_bad_input_and_repeated_migration_preserve_data(self):
        self.cli("analyze.py")
        before = self.ledger()
        self.cli("finance_db.py", "migrate", success=False)
        bad = self.imports / "invalid.csv"
        bad.write_text("unsupported,layout\n1,2\n", encoding="utf-8")
        self.cli("analyze.py", success=False)
        bad.unlink()
        self.cli("analyze.py")
        self.assertEqual(before, self.ledger())
