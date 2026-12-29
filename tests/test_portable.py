"""Run private archive and repository checks with synthetic files only."""
from contextlib import closing
import importlib.util
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import finance_db
import portable_backup as archive
from scripts.check_staged import check
from settings import EXAMPLE_PATH, ROOT


class RepositoryTests(unittest.TestCase):
    def test_only_reviewed_logo_is_allowed(self):
        path = "frontend/public/assets/fiscalfreak.png"
        image = (ROOT / path).read_bytes()
        self.assertIsNone(check(path, image, []))
        self.assertTrue(check(path, image + b"extra", []))
        self.assertTrue(check("other.png", image, []))

    def test_guard_rejects_data_even_if_forced_into_git(self):
        for filename in ("data/note.json", "config/household.local.json", "old.db-wal",
                         "account.csv", "receipt.pdf", "foo/.env.test", "test.hfb"):
            self.assertTrue(check(filename, b"example", []), filename)
        self.assertTrue(check("docs.md", b"https://docs.google.com/spreadsheets/d/" + b"X"*40, []))
        self.assertFalse(check("config/household.example.json", EXAMPLE_PATH.read_bytes(), []))


@unittest.skipUnless(importlib.util.find_spec("cryptography"), "Use the project virtual environment")
class PortableTests(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.source = self.root / "source data"
        self.target = self.root / "restored data"
        self.profile = self.root / "private.json"
        self.destination = self.root / "new profile.json"
        self.password = secrets.token_urlsafe()
        shutil.copyfile(EXAMPLE_PATH, self.profile)
        for path in (self.source, self.target):
            subprocess.run([sys.executable, "-B", "finance_db.py", "init"], cwd=ROOT,
                           env=dict(os.environ, DATA_DIR=str(path), FINANCE_PROFILE=str(self.profile)),
                           check=True, capture_output=True)
        self.select(self.source, self.profile)
        self.assertTrue(finance_db.update_plan(None, 0, {
            "accounts": [{"name": "Test", "amount": 123}], "allocations": [],
        }))
        (self.source / "imports" / "pending.csv").write_bytes(b"not yet ready to import")
        self.file = archive.pack(self.root / "test.hfb", password=self.password)
        self.select(self.target, self.destination)

    def select(self, folder, profile):
        self.enterContext(patch.object(archive, "DATA_DIR", folder))
        self.enterContext(patch.object(archive, "HOUSEHOLD_PATH", profile))
        self.enterContext(patch.object(finance_db, "DB", folder / "finance.db"))

    def test_restore_preserves_db_and_unprocessed_imports(self):
        archive.restore(self.file, password=self.password)
        self.assertEqual(self.destination.read_bytes(), self.profile.read_bytes())
        self.assertTrue((self.target / "reports" / "ledger.csv").is_file())
        self.assertFalse((self.target / "reports" / "dashboard.html").exists())
        self.assertEqual((self.target / "imports" / "pending.csv").read_bytes(), b"not yet ready to import")
        with finance_db.session() as db:
            self.assertEqual(finance_db.read_savings(db)["plan"]["accounts"][0]["amount"], 123)
        with self.assertRaisesRegex(ValueError, "empty household"):
            archive.restore(self.file, password=self.password)

    def test_failed_restore_leaves_empty_household_untouched(self):
        original = finance_db.DB.read_bytes()
        with self.assertRaisesRegex(ValueError, "passphrase"):
            archive.restore(self.file, password="incorrect")
        with self.assertRaisesRegex(ValueError, "passphrase"):
            self.file.write_bytes(self.file.read_bytes()[:-5])
            archive.restore(self.file, password=self.password)
        self.assertEqual(original, finance_db.DB.read_bytes())
        self.assertFalse(self.destination.exists())
        with closing(finance_db.connect(finance_db.DB, "ro")) as db:
            self.assertTrue(finance_db.is_pristine(db))

    def test_restore_v2_preserves_legacy_plan_without_seeding_example(self):
        self.select(self.source, self.profile)
        with closing(finance_db.connect(finance_db.DB)) as db, db:
            for table in reversed(finance_db.plan_records.TABLES):
                db.execute(f"DROP TABLE {table}")
            db.execute("PRAGMA user_version = 2")
            db.execute("INSERT INTO accounts VALUES ('ledger-only')")
            finance_db.write_plan(db, "2027-03", 3, {"remaining-0": 0, "amount-0": 15000})
            finance_db.write_monthly(db, dict(asOf="2027-03-10", cash=40000, reserve=0,
                                              remaining=[None] * 9, history={"2027-02": [None] * 10}))
            before = finance_db.read_monthly(db), finance_db.read_plans(db)
        older = archive.pack(self.root / "old.hfb", password=self.password)
        self.select(self.target, self.destination)
        archive.restore(older, password=self.password)
        with finance_db.session() as db:
            self.assertEqual((finance_db.read_monthly(db), finance_db.read_plans(db)), before)
            self.assertEqual(db.execute("SELECT state FROM household").fetchone()[0], "established")
            self.assertEqual(db.execute("SELECT id FROM plan_accounts").fetchone()[0], "ledger-only")
            self.assertEqual(db.execute("SELECT count(*) FROM bills").fetchone()[0], 0)
        original = finance_db.DB.read_bytes()
        finance_db.upgrade()
        self.assertEqual(finance_db.DB.read_bytes(), original)
