"""Encrypted, portable backup of the household database, settings and originals."""
from contextlib import closing
from datetime import datetime
import argparse
import base64
import getpass
import io
import os
from pathlib import Path, PurePosixPath
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

import finance_db
from settings import ROOT, DATA_DIR, HOUSEHOLD_PATH, EXAMPLE_PATH

# Preserve the file signature so existing encrypted backups remain readable.
MAGIC = b"HouseholdFinance\x01"
LIMIT = 512 * 1024 * 1024


def cipher(password, salt):
    from cryptography.fernet import Fernet
    from cryptography.hazmat.primitives.kdf.argon2 import Argon2id

    if not password:
        raise ValueError("A backup passphrase is required")
    kdf = Argon2id(salt=salt, length=32, iterations=3, lanes=4, memory_cost=65536)
    return Fernet(base64.urlsafe_b64encode(kdf.derive(password.encode("utf-8"))))


def passphrase(confirm=False):
    value = getpass.getpass("Portable backup passphrase: ")
    if confirm and value != getpass.getpass("Repeat passphrase: "):
        raise ValueError("Passphrases did not match")
    return value


def verify(path):
    with closing(finance_db.connect(path, "ro")) as db:
        if db.execute("PRAGMA integrity_check").fetchall()[0][0] != "ok":
            raise ValueError("Invalid database")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("Invalid database references")
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if not 1 <= version <= finance_db.VERSION:
            raise ValueError("Unsupported database version")


def pack(destination=None, *, password=None):
    if password is None:
        password = passphrase(confirm=True)
    salt = os.urandom(16)
    key = cipher(password, salt)
    if destination is None:
        tag = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        destination = DATA_DIR / "backups" / f"fiscalfreak-{tag}.hfb"
    destination = Path(destination).resolve()
    if destination.suffix.lower() != ".hfb":
        raise ValueError("Choose a new .hfb file")
    buf = io.BytesIO()
    from settings import load_household
    profile = HOUSEHOLD_PATH if HOUSEHOLD_PATH.exists() else EXAMPLE_PATH
    if profile == EXAMPLE_PATH:
        load_household()  # A missing explicitly selected profile must fail.
    else:
        load_household(profile)
    with TemporaryDirectory(dir=DATA_DIR) as tmp, zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as archive:
        snapshot = Path(tmp) / "finance.db"
        with closing(finance_db.connect(finance_db.DB, "ro")) as src, closing(sqlite3.connect(snapshot)) as dst:
            src.backup(dst)
        verify(snapshot)
        archive.write(snapshot, "finance.db")
        archive.write(profile, "household.local.json")
        size = snapshot.stat().st_size + profile.stat().st_size
        for name in ("imports", "config"):
            folder = DATA_DIR / name
            for path in sorted(folder.rglob("*")):
                if path.is_symlink() or path.is_junction() or not path.resolve().is_relative_to(DATA_DIR.resolve()):
                    raise ValueError("Backups require regular local files")
                if path.is_file():
                    size += path.stat().st_size
                    if size > LIMIT:
                        raise ValueError("Portable backup exceeds 512 MiB. Archive older originals separately.")
                    archive.write(path, path.relative_to(DATA_DIR).as_posix())
        if size > LIMIT:
            raise ValueError("Portable backup exceeds 512 MiB")
    encrypted = MAGIC + salt + key.encrypt(buf.getvalue())
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("xb") as output:
        output.write(encrypted)
    return destination


def unpack(path, stage, password):
    from cryptography.fernet import InvalidToken

    if path.stat().st_size > 2 * LIMIT:
        raise ValueError("Backup file is too large")
    content = path.read_bytes()
    if not content.startswith(MAGIC):
        raise ValueError("Expected a portable .hfb backup")
    start = len(MAGIC)
    key = cipher(password, content[start:start+16])
    try:
        payload = key.decrypt(content[start+16:])
    except InvalidToken:
        raise ValueError("Incorrect passphrase or damaged backup") from None

    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        if sum(entry.file_size for entry in archive.infolist()) > LIMIT:
            raise ValueError("Backup is too large")
        for entry in archive.infolist():
            name = PurePosixPath(entry.filename)
            if (name.is_absolute() or ".." in name.parts or "\\" in entry.filename or ":" in entry.filename
                    or not name.parts or (name.parts[0] not in ("imports", "config")
                    and entry.filename not in ("finance.db", "household.local.json"))):
                raise ValueError("Invalid file in backup")
            out = stage / name
            out.parent.mkdir(parents=True, exist_ok=True)
            with out.open("xb") as file:
                file.write(archive.read(entry))
    verify(stage / "finance.db")
    if not (stage / "household.local.json").is_file():
        raise ValueError("Missing household profile")


def ensure_empty():
    if finance_db.DB.exists():
        with closing(finance_db.connect(finance_db.DB, "ro")) as db:
            if not finance_db.is_pristine(db):
                raise ValueError("Restore needs a new or empty household. Select a fresh DATA_DIR.")
    for dirname in ("imports", "config"):
        if any(p.is_file() for p in (DATA_DIR / dirname).rglob("*")):
            raise ValueError(f"Existing {dirname} files would mix with restored data")
    if any(DATA_DIR.glob("finance.db-*")):
        raise ValueError("Close the running database before restoring")


def restore(path, *, password=None):
    path = Path(path).resolve()
    ensure_empty()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if password is None:
        password = passphrase()
    with TemporaryDirectory(dir=DATA_DIR) as folder:
        stage = Path(folder)
        unpack(path, stage, password)
        profile = stage / "household.local.json"
        if HOUSEHOLD_PATH.exists() and HOUSEHOLD_PATH.read_bytes() != profile.read_bytes():
            raise ValueError("A different local profile already exists. Select a new FINANCE_PROFILE.")
        env = dict(os.environ, DATA_DIR=str(stage), FINANCE_PROFILE=str(profile))
        for args in (["finance_db.py", "upgrade"], ["finance_db.py", "reports"]):
            subprocess.run([sys.executable, "-B", *args], cwd=ROOT, env=env, check=True)
        verify(stage / "finance.db")
        ensure_empty()
        for name in ("imports/new-accounts", "imports/statements", "backups", "config"):
            (DATA_DIR / name).mkdir(parents=True, exist_ok=True)
        HOUSEHOLD_PATH.parent.mkdir(parents=True, exist_ok=True)
        written = []
        replaced = []
        try:
            if not HOUSEHOLD_PATH.exists():
                with HOUSEHOLD_PATH.open("xb") as out:
                    written.append(HOUSEHOLD_PATH)
                    out.write(profile.read_bytes())
            # Publish the validated DB last. Keep existing empty-state reports for rollback.
            for group in ("imports", "config", "reports", "finance.db"):
                source = stage / group
                files = [source] if source.is_file() else list(source.rglob("*"))
                for item in files:
                    if not item.is_file():
                        continue
                    relative = item.relative_to(stage)
                    target = DATA_DIR / relative
                    target.parent.mkdir(parents=True, exist_ok=True)
                    if target.exists():
                        previous = stage / "previous" / relative
                        previous.parent.mkdir(parents=True, exist_ok=True)
                        target.replace(previous)
                        replaced.append((previous, target))
                    item.replace(target)
                    written.append(target)
        except BaseException:
            for target in reversed(written):
                target.unlink(missing_ok=True)
            for old, target in replaced:
                old.replace(target)
            raise
    print("Household restored and reports regenerated.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, nargs="?")
    try:
        print(pack(parser.parse_args().destination))
    except (ValueError, OSError, sqlite3.Error) as error:
        parser.error(str(error))
