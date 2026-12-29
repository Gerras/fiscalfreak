"""Shared SQLite connection settings for SQLAlchemy and direct driver access."""
import sqlite3

from sqlalchemy import create_engine, event
from sqlalchemy.pool import NullPool


def connect(path, mode="rw"):
    db = sqlite3.connect(f"{path.resolve().as_uri()}?mode={mode}", uri=True, timeout=15)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def engine_for(path, mode="rw"):
    """Use one fresh connection per transaction and reserve write access up front."""
    engine = create_engine("sqlite://", creator=lambda: connect(path, mode), poolclass=NullPool)

    @event.listens_for(engine, "connect")
    def disable_implicit_begin(db, _):
        db.isolation_level = None

    @event.listens_for(engine, "begin")
    def begin(connection):
        connection.exec_driver_sql("BEGIN" if mode == "ro" else "BEGIN IMMEDIATE")

    return engine
