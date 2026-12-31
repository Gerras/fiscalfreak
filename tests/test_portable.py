"""Run private archive and repository checks with synthetic files only."""
import os
import secrets
import subprocess
import sys

import pytest

import finance_db
import portable_backup as archive
from scripts.check_staged import check
from settings import ROOT


RESTORE = "/api/onboarding/restore"


def test_only_reviewed_logo_is_allowed():
    path = "frontend/public/assets/fiscalfreak.png"
    image = (ROOT / path).read_bytes()
    assert check(path, image, []) is None
    assert check(path, image + b"extra", [])
    assert check("other.png", image, [])


@pytest.mark.parametrize("filename", [
    "data/note.json", "config/household.local.json", "old.db-wal", "account.csv",
    "receipt.pdf", "foo/.env.test", "test.hfb",
])
def test_guard_rejects_data_even_if_forced_into_git(filename):
    assert check(filename, b"example", [])


def test_guard_rejects_spreadsheet_id_in_documentation():
    assert check("docs.md", b"https://docs.google.com/spreadsheets/d/" + b"X" * 40, [])


def test_guard_accepts_fictional_profile(example_profile):
    assert not check("config/household.example.json", example_profile.read_bytes(), [])


@pytest.fixture
def portable_backup(household_dir, tmp_path, example_profile, monkeypatch):
    source = tmp_path / "source data"
    for folder in (source, household_dir):
        subprocess.run(
            [sys.executable, "-B", "finance_db.py", "init"],
            cwd=ROOT, env=dict(os.environ, DATA_DIR=str(folder)), check=True, capture_output=True,
        )
    password = secrets.token_urlsafe()
    with monkeypatch.context() as original:
        original.setattr(archive, "DATA_DIR", source)
        original.setattr(finance_db, "DB", source / "finance.db")
        assert finance_db.update_plan(None, 0, {
            "accounts": [{"name": "Test", "amount": 123}], "allocations": [],
        })
        (source / "imports/pending.csv").write_bytes(b"not yet ready to import")
        backup = archive.pack(tmp_path / "test.hfb", password=password)

    monkeypatch.setattr(archive, "HOUSEHOLD_PATH", tmp_path / "new profile.json")
    return backup, password


@pytest.mark.slow
def test_restore_preserves_db_and_unprocessed_imports(portable_backup, household_dir, example_profile):
    backup, password = portable_backup
    archive.restore(backup, password=password)
    assert archive.HOUSEHOLD_PATH.read_bytes() == example_profile.read_bytes()
    assert (household_dir / "reports/ledger.csv").is_file()
    assert not (household_dir / "reports/dashboard.html").exists()
    assert (household_dir / "imports/pending.csv").read_bytes() == b"not yet ready to import"
    with finance_db.session() as db:
        assert finance_db.read_savings(db)["plan"]["accounts"][0]["amount"] == 123

    with pytest.raises(ValueError, match="empty household"):
        archive.restore(backup, password=password)


@pytest.mark.slow
@pytest.mark.parametrize("failure", ["wrong-passphrase", "truncated-archive"])
def test_failed_restore_leaves_empty_household_untouched(portable_backup, failure):
    backup, password = portable_backup
    original = finance_db.DB.read_bytes()
    if failure == "wrong-passphrase":
        password = "incorrect"
    else:
        backup.write_bytes(backup.read_bytes()[:-5])

    with pytest.raises(ValueError, match="passphrase"):
        archive.restore(backup, password=password)
    assert finance_db.DB.read_bytes() == original
    assert not archive.HOUSEHOLD_PATH.exists()
    with finance_db.session() as db:
        assert finance_db.is_pristine(db)


@pytest.mark.api
@pytest.mark.anyio
@pytest.mark.slow
async def test_welcome_restore_reopens_the_household_and_refuses_replacement(
        portable_backup, open_client, household_dir, example_profile, monkeypatch):
    import settings

    backup, password = portable_backup
    monkeypatch.setattr(settings, "HOUSEHOLD_PATH", archive.HOUSEHOLD_PATH)
    upload = dict(files={"backup": (backup.name, backup.read_bytes())}, data={"passphrase": password})
    async with open_client() as client:
        response = await client.put(RESTORE, **upload)
        assert response.status_code == 204
        assert response.content == b""
        assert response.headers["cache-control"] == "no-store"
        assert (await client.get("/api/onboarding")).json()["state"] == "established"
        assert (await client.get("/api/dashboard")).status_code == 200
        assert (await client.get("/api/savings")).json()["plan"]["accounts"] == [{"name": "Test", "amount": 123}]
        assert settings.load_household() == settings.load_household(example_profile)
        assert (household_dir / "imports/pending.csv").read_bytes() == b"not yet ready to import"
        original = finance_db.DB.read_bytes()
        conflict = await client.put(RESTORE, **upload)
        assert conflict.status_code == 409
        assert conflict.json() == {"detail": "Restore requires an empty household and a matching or absent profile."}
        assert finance_db.DB.read_bytes() == original


@pytest.mark.api
@pytest.mark.anyio
@pytest.mark.slow
async def test_wrong_passphrase_preserves_pristine_household(portable_backup, open_client):
    backup, _ = portable_backup
    original = finance_db.DB.read_bytes()
    async with open_client() as client:
        response = await client.put(RESTORE, files={"backup": (backup.name, backup.read_bytes())},
                                    data={"passphrase": "wrong"})
        assert response.status_code == 400
        assert response.json() == {"detail": "Check the passphrase and choose a valid FiscalFreak backup."}
        assert (await client.get("/api/onboarding")).json()["state"] == "pristine"
    assert finance_db.DB.read_bytes() == original
    assert not archive.HOUSEHOLD_PATH.exists()
