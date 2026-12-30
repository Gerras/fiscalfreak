"""Check the SQLAlchemy mapping and transaction boundary against disposable SQLite files."""
import sqlite3

import pytest
from sqlalchemy import inspect, select
from sqlalchemy.pool import NullPool

import finance_db
from database.connection import engine_for
from database.models import Base, Savings, accounts, transactions


@pytest.fixture
def mapped_db(tmp_path):
    path = tmp_path / "mapped.db"
    Base.metadata.create_all(engine_for(path, "rwc"))
    return path


def test_metadata_matches_head_tables(migrated_db, mapped_db):
    migrated = inspect(engine_for(migrated_db, "ro"))
    mapped = inspect(engine_for(mapped_db, "ro"))
    tables = [name for name in migrated.get_table_names() if name != "alembic_version"]
    assert set(tables) == set(Base.metadata.tables)
    assert mapped.get_table_names() == tables


@pytest.mark.parametrize("table", sorted(Base.metadata.tables))
def test_metadata_matches_head_schema(migrated_db, mapped_db, table):
    migrated = engine_for(migrated_db, "ro")
    mapped = engine_for(mapped_db, "ro")
    with migrated.connect() as original, mapped.connect() as generated:
        for pragma in ("table_info", "foreign_key_list"):
            sql = f"PRAGMA {pragma}({table})"
            assert original.exec_driver_sql(sql).all() == generated.exec_driver_sql(sql).all()
        before, after = inspect(original), inspect(generated)
        assert before.get_indexes(table) == after.get_indexes(table)
        assert sorted(before.get_check_constraints(table), key=str) == sorted(
            after.get_check_constraints(table), key=str
        )


def test_engine_and_driver_share_one_transaction(migrated_db, monkeypatch):
    path = migrated_db.rename(migrated_db.with_name("test #1.db"))
    monkeypatch.setattr(finance_db, "DB", path)
    engine = engine_for(path)
    assert isinstance(engine.pool, NullPool)
    with engine.begin() as connection:
        db = connection.connection.driver_connection
        assert db.row_factory is sqlite3.Row
        assert db.execute("PRAGMA busy_timeout").fetchone()[0] == 15000
        assert db.in_transaction
        db.execute("INSERT INTO savings VALUES (1, 3)")
        assert connection.scalar(select(Savings.revision)) == 3
        connection.execute(accounts.insert().values(id="card"))
        assert db.execute("SELECT id FROM accounts").fetchone()["id"] == "card"

    with finance_db.session() as db:
        assert db.in_transaction
        assert db.execute("SELECT revision FROM savings").fetchone()[0] == 3
        assert db.execute("SELECT id FROM accounts").fetchone()["id"] == "card"
        with pytest.raises(sqlite3.OperationalError, match="readonly"):
            db.execute("DELETE FROM accounts")


def test_foreign_key_failure_rolls_back_both_paths(migrated_db):
    with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"):
        with finance_db.transaction(write=True) as connection:
            db = connection.connection.driver_connection
            db.execute("INSERT INTO savings VALUES (1, 3)")
            connection.execute(accounts.insert().values(id="card"))
            connection.execute(transactions.insert().values(id="t1", account="missing"))

    with finance_db.session() as db:
        assert db.execute("SELECT * FROM savings").fetchone() is None
        assert db.execute("SELECT * FROM accounts").fetchone() is None


@pytest.mark.parametrize("write", [False, True], ids=["read", "write"])
def test_missing_database_raises_driver_error_without_creating_file(household_dir, write):
    with pytest.raises(sqlite3.OperationalError, match="unable to open database file"):
        with finance_db.session(write=write):
            pytest.fail("Opened a missing database")
    assert not (household_dir / "finance.db").exists()
