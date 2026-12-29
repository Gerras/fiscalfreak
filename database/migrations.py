"""Adopt the shipped SQLite schemas and delegate subsequent upgrades to Alembic."""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from alembic.util import CommandError
from sqlalchemy.exc import SQLAlchemyError

from database.connection import engine_for
from migrations.versions import initial, report_options


def _config():
    return Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))


_scripts = ScriptDirectory.from_config(_config())
HEAD = _scripts.get_current_head()
_REVISIONS = {script.revision for script in _scripts.walk_revisions()}


def _managed_revision(db):
    """An absent table signals a possible legacy database. Invalid tracking fails closed."""
    columns = db.execute("PRAGMA table_info(alembic_version)").fetchall()
    if not columns:
        return None
    if (len(columns) != 1 or columns[0][1] != "version_num" or not columns[0][5]
            or db.execute("PRAGMA user_version").fetchone()[0] != 0):
        raise ValueError("Invalid database version table")
    rows = db.execute("SELECT version_num FROM alembic_version").fetchall()
    if len(rows) != 1 or rows[0][0] not in _REVISIONS:
        raise ValueError("Unsupported database revision")
    return rows[0][0]


def is_current(db):
    """Only a database already at head may serve application reads and writes."""
    return _managed_revision(db) == HEAD


def _schema(db):
    # Compare SQLite's stored definitions, including constraints and explicit indexes.
    return {name: " ".join(sql.split()) for name, sql in db.execute(
        "SELECT name, sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'"
    )}


def _legacy_revision(db):
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if version not in (1, 2):
        raise ValueError(f"Unsupported database version {version}")
    # Reuse the frozen revision DDL without running migrations against the household.
    with closing(sqlite3.connect(":memory:")) as expected:
        for statement in initial.DDL + (report_options.DDL if version == 2 else ()):
            expected.execute(statement)
        if _schema(db) != _schema(expected):
            raise ValueError(f"Invalid legacy database schema for version {version}")
    return initial.revision if version == 1 else report_options.revision


def verify_revision(db):
    """Accept a known revision or a complete legacy database for portable restore."""
    return _managed_revision(db) or _legacy_revision(db)


def upgrade(connection, *, backup=None):
    """Return the starting revision, or None for a new database. Only new files skip backup."""
    db = connection.connection.driver_connection
    current = None
    config = _config()
    config.attributes["connection"] = connection
    try:
        if backup is not None:
            current = _managed_revision(db)
            if current == HEAD:
                return current
            legacy = current is None
            if legacy:
                current = _legacy_revision(db)
            backup()
            if legacy:
                command.stamp(config, current)
                db.execute("PRAGMA user_version = 0")
        command.upgrade(config, "head")
    except (CommandError, SQLAlchemyError) as error:
        raise ValueError(f"Database migration failed: {error}") from error
    if not is_current(db):
        raise ValueError("Database migration did not reach head")
    return current


def main():
    """Compare the models with a disposable database migrated to the current head."""
    parser = argparse.ArgumentParser(description=main.__doc__)
    parser.add_argument("message", nargs="?", help="Generate a revision with this description")
    args = parser.parse_args()
    with TemporaryDirectory() as folder:
        with engine_for(Path(folder) / "schema.db", "rwc").begin() as connection:
            upgrade(connection)
            config = _config()
            config.attributes["connection"] = connection
            if args.message:
                command.revision(config, message=args.message, autogenerate=True)
            else:
                command.check(config)


if __name__ == "__main__":
    main()
