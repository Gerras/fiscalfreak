"""Select fictional settings before collection and isolate each test's writable state."""
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

import httpx
import pytest


def pytest_configure(config):
    """Protect imports during collection, even for a single test or --collect-only."""
    work = TemporaryDirectory(prefix="fiscalfreak-tests-")
    config.add_cleanup(work.cleanup)
    root = Path(work.name)
    profile = root / "profile.json"
    shutil.copyfile(Path(__file__).resolve().parents[1] / "config/household.example.json", profile)
    env = pytest.MonkeyPatch()
    config.add_cleanup(env.undo)
    env.delenv("FINANCE_SCHEMA_ONLY", raising=False)
    env.setenv("FINANCE_TEST_MODE", "1")
    env.setenv("FINANCE_PROFILE", str(profile))
    env.setenv("DATA_DIR", str(root / "uninitialized"))


@pytest.fixture
def example_profile(tmp_path, monkeypatch):
    """Give the test and any CLI children a writable, fictional profile."""
    import settings

    profile = tmp_path / "profile.json"
    shutil.copyfile(settings.EXAMPLE_PATH, profile)
    monkeypatch.setenv("FINANCE_PROFILE", str(profile))
    monkeypatch.setattr(settings, "HOUSEHOLD_PATH", profile)
    return profile


@pytest.fixture
def household_dir(tmp_path, example_profile, monkeypatch):
    """Redirect paths captured by imports as well as paths used by subprocesses."""
    import analyze
    import convert_exports
    import finance_db
    import portable_backup
    import settings

    folder = tmp_path / "data"
    folder.mkdir()
    monkeypatch.setenv("DATA_DIR", str(folder))
    for module in (settings, finance_db, analyze, convert_exports, portable_backup):
        monkeypatch.setattr(module, "DATA_DIR", folder)
    monkeypatch.setattr(portable_backup, "HOUSEHOLD_PATH", example_profile)
    monkeypatch.setattr(finance_db, "DB", folder / "finance.db")
    return folder


@pytest.fixture
def cli(household_dir):
    """Run project commands against the isolated household and check the exit status."""
    from settings import ROOT

    def run(script, *args, error=None):
        result = subprocess.run(
            [sys.executable, "-B", script, *args], cwd=ROOT, capture_output=True, text=True,
        )
        assert result.returncode == (2 if error else 0), result.stderr or result.stdout
        if error:
            assert error in result.stderr
        return result.stdout

    return run


@pytest.fixture
def household_db(household_dir):
    """Initialize an empty household using the production setup path."""
    import finance_db

    finance_db.initialize("init")
    return finance_db.DB


@pytest.fixture
def migrated_db(household_dir):
    """Create only the schema, without seed rows or a reports directory."""
    import finance_db
    from database import migrations
    from database.connection import engine_for

    with engine_for(finance_db.DB, "rwc").begin() as connection:
        migrations.upgrade(connection)
    return finance_db.DB


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def open_client(household_dir):
    """Create a new client for the current household without starting a server."""
    from backend.main import app

    def open_http():
        origin = "http://127.0.0.1:8765"
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=origin, headers={"Origin": origin},
        )

    return open_http


@pytest.fixture
async def client(household_db, open_client):
    async with open_client() as http:
        yield http


@pytest.fixture
async def migrated_client(migrated_db, open_client):
    async with open_client() as http:
        yield http
