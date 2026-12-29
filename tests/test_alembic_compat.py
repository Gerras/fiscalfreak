"""Exercise legacy adoption and portable restore with disposable households."""
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import finance_db
import portable_backup as archive
from database.migrations import HEAD
from migrations.versions import initial, report_options
from settings import EXAMPLE_PATH, ROOT


def create_legacy(path, version=2):
    """Use the original v2 schema even after later revisions add new tables."""
    path.parent.mkdir(exist_ok=True)
    with closing(sqlite3.connect(path)) as db, db:
        for statement in (*initial.DDL, *report_options.DDL):
            db.execute(statement)
        db.execute(f"PRAGMA user_version = {version}")


def household_data(db):
    return (finance_db.read_ledger(db, with_sources=True),
            finance_db.read_report_options(db),
            finance_db.read_rules(db, "merchants"),
            finance_db.read_monthly(db),
            finance_db.read_plans(db),
            finance_db.read_savings(db))


class AlembicCompatibilityTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.target = self.root / "target"
        self.db = self.target / "finance.db"
        self.profile = self.root / "household.local.json"
        self.enterContext(patch.object(finance_db, "DATA_DIR", self.target))
        self.enterContext(patch.object(finance_db, "DB", self.db))
        self.enterContext(patch.object(archive, "DATA_DIR", self.target))
        self.enterContext(patch.object(archive, "HOUSEHOLD_PATH", self.profile))

    def initialize(self):
        subprocess.run([sys.executable, "-B", "finance_db.py", "init"], cwd=ROOT,
                       env=dict(os.environ, DATA_DIR=str(self.target), FINANCE_PROFILE=str(EXAMPLE_PATH)),
                       check=True, capture_output=True)

    def legacy_archive(self):
        source = self.root / "source"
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
            finance_db.write_monthly(db, dict(asOf="2027-03-10", cash=40000, reserve=0,
                                              remaining=[None] * 9, history={"2027-02": [None] * 10}))
        with closing(finance_db.connect(path, "ro")) as db:
            expected = household_data(db)
        profile = self.root / "source.json"
        profile.write_bytes(EXAMPLE_PATH.read_bytes())
        with (patch.object(finance_db, "DB", path), patch.object(archive, "DATA_DIR", source),
              patch.object(archive, "HOUSEHOLD_PATH", profile)):
            backup = archive.pack(self.root / "legacy.hfb", password="test")
        return backup, expected

    def test_restore_v2_preserves_data_and_report_selection(self):
        self.initialize()
        backup, expected = self.legacy_archive()
        archive.restore(backup, password="test")
        summary = json.loads((self.target / "reports/summary.json").read_text(encoding="utf-8"))
        self.assertEqual(summary["cycle_day"], 17)
        self.assertEqual(summary["net"], 1250)
        with finance_db.session() as db:
            self.assertEqual(household_data(db), expected)
            self.assertFalse(finance_db.is_pristine(db))
            self.assertEqual(db.execute("SELECT state FROM household").fetchone()[0], "established")
            self.assertEqual(db.execute("SELECT id FROM plan_accounts").fetchone()[0], "card")
            self.assertEqual(db.execute("SELECT count(*) FROM bills").fetchone()[0], 0)
        original = self.db.read_bytes()
        finance_db.upgrade()
        self.assertEqual(self.db.read_bytes(), original)
        with finance_db.session() as db:
            self.assertEqual(household_data(db), expected)
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone(), (0,))
            self.assertEqual(db.execute("SELECT version_num FROM alembic_version").fetchall(), [(HEAD,)])

    def test_malformed_and_future_legacy_databases_are_never_stamped(self):
        for version, missing_table in ((2, True), (3, False)):
            with self.subTest(version=version):
                create_legacy(self.db, version)
                if missing_table:
                    with closing(sqlite3.connect(self.db)) as db, db:
                        db.execute("DROP TABLE report_options")
                before = self.db.read_bytes()
                with self.assertRaises(ValueError):
                    finance_db.upgrade()
                self.assertEqual(self.db.read_bytes(), before)
                self.db.unlink()

    def test_unknown_revision_cannot_be_opened_or_replaced(self):
        self.initialize()
        backup, _ = self.legacy_archive()
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("UPDATE alembic_version SET version_num = 'future_revision'")
        before = self.db.read_bytes()
        with self.assertRaises(ValueError), finance_db.session():
            self.fail("Unknown revision opened")
        with self.assertRaises(ValueError):
            finance_db.upgrade()
        with self.assertRaises(ValueError):
            archive.restore(backup, password="test")
        self.assertEqual(self.db.read_bytes(), before)
        self.assertFalse(self.profile.exists())
