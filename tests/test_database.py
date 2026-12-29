"""Check the SQLAlchemy mapping and transaction boundary against disposable SQLite files."""
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from sqlalchemy import inspect, select
from sqlalchemy.pool import NullPool

import finance_db
from database import migrations
from database.connection import engine_for
from database.models import Base, Savings, accounts, transactions


class DatabaseTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(TemporaryDirectory())
        self.path = Path(folder) / "test #1.db"
        self.enterContext(patch.object(finance_db, "DB", self.path))
        with engine_for(self.path, "rwc").begin() as connection:
            migrations.upgrade(connection)

    def test_metadata_matches_head(self):
        migrated = engine_for(self.path, "ro")
        mapped = engine_for(self.path.with_name("mapped.db"), "rwc")
        Base.metadata.create_all(mapped)
        with migrated.connect() as original, mapped.connect() as generated:
            before, after = inspect(original), inspect(generated)
            tables = [name for name in before.get_table_names() if name != "alembic_version"]
            self.assertEqual(set(tables), set(Base.metadata.tables))
            self.assertEqual(after.get_table_names(), tables)
            for table in tables:
                with self.subTest(table=table):
                    for pragma in ("table_info", "foreign_key_list"):
                        sql = f"PRAGMA {pragma}({table})"
                        self.assertEqual(original.exec_driver_sql(sql).all(),
                                         generated.exec_driver_sql(sql).all())
                    self.assertEqual(before.get_indexes(table), after.get_indexes(table))
                    self.assertCountEqual(before.get_check_constraints(table),
                                          after.get_check_constraints(table))

    def test_engine_and_driver_share_one_transaction(self):
        engine = engine_for(self.path)
        self.assertIsInstance(engine.pool, NullPool)
        with engine.begin() as connection:
            db = connection.connection.driver_connection
            self.assertIs(db.row_factory, sqlite3.Row)
            self.assertEqual(db.execute("PRAGMA busy_timeout").fetchone()[0], 15000)
            self.assertTrue(db.in_transaction)
            db.execute("INSERT INTO savings VALUES (1, 3)")
            self.assertEqual(connection.scalar(select(Savings.revision)), 3)
            connection.execute(accounts.insert().values(id="card"))
            self.assertEqual(db.execute("SELECT id FROM accounts").fetchone()["id"], "card")
        with finance_db.session() as db:
            self.assertTrue(db.in_transaction)
            self.assertEqual(db.execute("SELECT revision FROM savings").fetchone()[0], 3)
            with self.assertRaises(sqlite3.OperationalError):
                db.execute("DELETE FROM accounts")

    def test_foreign_key_failure_rolls_back_both_paths(self):
        with self.assertRaises(sqlite3.IntegrityError):
            with finance_db._transaction(write=True) as connection:
                db = connection.connection.driver_connection
                db.execute("INSERT INTO savings VALUES (1, 3)")
                connection.execute(accounts.insert().values(id="card"))
                connection.execute(transactions.insert().values(id="t1", account="missing"))
        with finance_db.session() as db:
            self.assertIsNone(db.execute("SELECT * FROM savings").fetchone())
            self.assertIsNone(db.execute("SELECT * FROM accounts").fetchone())

    def test_missing_database_raises_driver_error_without_creating_file(self):
        missing = self.path.with_name("missing.db")
        with patch.object(finance_db, "DB", missing):
            for write in (False, True):
                with self.assertRaises(sqlite3.OperationalError):
                    with finance_db.session(write=write):
                        self.fail("Opened a missing database")
                self.assertFalse(missing.exists())
