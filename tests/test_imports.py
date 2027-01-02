"""Exercise multipart previews and atomic imports against an isolated household."""
import asyncio
from hashlib import sha256

import pytest

import analyze
import finance_db
from backend import imports
from test_onboarding_finish import finish, maple, save

pytestmark = [pytest.mark.api, pytest.mark.anyio]

PREVIEW = "/api/imports/preview"
COMMIT = "/api/imports/commit"
HEADER = b"date,account,merchant,amount,status,kind\n"
PURCHASE = b"2027-03-11,visa,Market,12.34,posted,expense\n"
REFUND = b"2027-03-12,visa,Market,-2.00,posted,refund\n"
STALE = {"detail": "This selection or household changed. Preview the files again."}


@pytest.fixture
async def configured(client):
    draft = maple()
    draft["accounts"][0]["provider"] = "scotia-bank"
    draft["accounts"][1]["provider"] = "scotia-visa"
    revision = await save(client, draft)
    assert (await finish(client, revision, acknowledged=True)).status_code == 200
    return client


def csv_file(content, name="activity.csv"):
    return ("files", (name, content, "text/csv"))


async def preview(client, files):
    response = await client.post(PREVIEW, files=files)
    assert response.status_code == 200
    return response.json()


async def commit(client, files, token):
    return await client.post(COMMIT, files=files, data={"token": token})


async def test_preview_is_read_only_and_distinguishes_explicit_coverage(configured, household_db, household_dir):
    before = household_db.read_bytes()
    files = [
        csv_file(HEADER + PURCHASE),
        csv_file(b"date,account,merchant,amount,status,coverage_start,coverage_end\n"
                 b"2027-03-12,bank,Shop,5.00,posted,2027-03-01,2027-03-31\n", "bank.csv"),
    ]
    result = await preview(configured, files)
    assert len(result["token"]) == 64
    assert result["files"] == [
        dict(name="activity.csv", status="ready", accounts=["Visa •••• 0012"], rows=1,
             start="2027-03-11", end="2027-03-11", explicit=False, error=None, statement=None),
        dict(name="bank.csv", status="ready", accounts=["Chequing •••• 0012"], rows=1,
             start="2027-03-01", end="2027-03-31", explicit=True, error=None, statement=None),
    ]
    assert household_db.read_bytes() == before
    assert not list((household_dir / "imports").rglob("*.csv"))
    assert not list((household_dir / "backups").iterdir())


async def test_commit_reconciles_occurrences_and_posting_without_overwriting_originals(configured, household_dir):
    first = HEADER + PURCHASE + PURCHASE + PURCHASE.replace(b"posted", b"pending").replace(b"12.34", b"5.00")
    second = HEADER + PURCHASE + PURCHASE + PURCHASE.replace(b"12.34", b"5.00") + REFUND
    files = [csv_file(first), csv_file(second), csv_file(first, "renamed.csv")]
    result = await preview(configured, files)
    assert [item["status"] for item in result["files"]] == ["ready", "ready", "duplicate"]
    response = await commit(configured, files, result["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 2, "statements": 0, "skipped": 1, "review": 4}
    archive = household_dir / "imports/dashboard"
    assert {path.read_bytes() for path in archive.iterdir()} == {first, second}
    backup, = (household_dir / "backups").glob("*.db")
    with finance_db._connection(backup, "ro") as connection:
        assert connection.exec_driver_sql("SELECT COUNT(*) FROM transactions").scalar() == 0
    dashboard = (await configured.get("/api/dashboard")).json()
    assert dashboard["net"] == 2768
    assert dashboard["cycle_day"] == 17
    assert (await configured.get("/api/review")).json()["total_count"] == 4
    with finance_db.session() as db:
        rows = finance_db.read_transactions(db)
        assert [row["amount"] for row in rows] == [500, 1234, 1234, -200]
        assert {row["status"] for row in rows} == {"posted"}
    repeated = await preview(configured, files)
    assert all(item["status"] == "duplicate" for item in repeated["files"])
    response = await commit(configured, files, repeated["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 0, "statements": 0, "skipped": 3, "review": 4}
    assert (await configured.get("/api/dashboard")).json() == dashboard
    assert list((household_dir / "backups").glob("*.db")) == [backup]
    with finance_db.session(write=True) as db:
        analyze.reconcile(db, sorted((household_dir / "imports").glob("*.csv")))
        assert finance_db.read_transactions(db) == rows


async def test_pending_duplicates_stay_out_of_actionable_counts(configured):
    pending = PURCHASE.replace(b"posted", b"pending")
    files = [csv_file(HEADER + pending + pending + REFUND + REFUND)]
    result = await preview(configured, files)
    response = await commit(configured, files, result["token"])
    assert response.status_code == 200
    assert response.json()["review"] == 2
    assert (await configured.get("/api/dashboard")).json()["review_count"] == 2

    attention = (await configured.get("/api/review")).json()
    assert attention["total_count"] == attention["attention_count"] == 2
    assert attention["pending_count"] == 2
    assert all("Uncertain category" in row["review_reason"] for row in attention["items"])
    queued = (await configured.get("/api/review?queue=pending&sort_by=account")).json()
    assert queued["total_count"] == 2
    for row in queued["items"]:
        assert row["account"] == "Visa"
        assert row["description"] == "market"
        assert row["amount"] == 1234
        assert "Pending, excluded" in row["review_reason"]
    rows = attention["items"] + queued["items"]
    assert len({row["id"] for row in rows}) == 4
    assert all("Identical transaction" in row["review_reason"] for row in rows)


@pytest.mark.parametrize("invalid", [
    pytest.param(csv_file(HEADER + PURCHASE.replace(b"visa", b"unknown")), id="unknown-account"),
    pytest.param(csv_file(HEADER + PURCHASE + b"broken\n"), id="malformed-row"),
    pytest.param(csv_file(b"unsupported\n"), id="unsupported-layout"),
    pytest.param(csv_file(HEADER + PURCHASE, "../outside.csv"), id="traversal"),
    pytest.param(csv_file(HEADER + PURCHASE, "CON.csv"), id="reserved-name"),
    pytest.param(csv_file(b""), id="empty"),
])
async def test_invalid_file_blocks_entire_batch(configured, household_dir, invalid):
    files = [csv_file(HEADER + PURCHASE), invalid]
    result = await preview(configured, files)
    valid, rejected = result["files"]
    assert valid["status"] == "ready"
    assert rejected["status"] == "error"
    assert rejected["error"]
    response = await commit(configured, files, result["token"])
    assert response.status_code == 400
    assert response.json() == {"detail": "Remove the files with errors before importing."}
    assert not list((household_dir / "imports").rglob("*.csv"))
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)
        assert not db.execute("SELECT * FROM exports").fetchall()


async def test_changed_bytes_and_account_configuration_invalidate_preview(configured, household_dir):
    files = [csv_file(HEADER + PURCHASE)]
    result = await preview(configured, files)
    changed = await commit(configured, [csv_file(HEADER + REFUND)], result["token"])
    assert changed.status_code == 409
    assert changed.json() == STALE
    with finance_db.session(write=True) as db:
        db.execute("UPDATE plan_accounts SET last_four='8712' WHERE id='visa'")
    stale = await commit(configured, files, result["token"])
    assert stale.status_code == 409
    assert stale.json() == STALE
    assert not list((household_dir / "imports").rglob("*.csv"))
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)


async def test_competing_batches_cannot_commit_a_stale_subset(configured, household_dir):
    files = [csv_file(HEADER + PURCHASE), csv_file(HEADER + REFUND)]
    batch = await preview(configured, files)
    subset = await preview(configured, files[:1])
    first, second = await asyncio.gather(
        commit(configured, files, batch["token"]), commit(configured, files[:1], subset["token"]),
    )
    assert sorted([first.status_code, second.status_code]) == [200, 409]
    winner, loser = (first, second) if first.status_code == 200 else (second, first)
    assert loser.json() == STALE
    count = 2 if winner is first else 1
    assert winner.json() == {"imported": count, "statements": 0, "skipped": 0, "review": count}
    with finance_db.session() as db:
        assert len(finance_db.read_transactions(db)) == count
    assert len(list((household_dir / "imports/dashboard").iterdir())) == count


async def test_failure_publishing_second_original_rolls_back_all_new_data(configured, household_dir, monkeypatch):
    saved = [csv_file(HEADER + PURCHASE)]
    result = await preview(configured, saved)
    assert (await commit(configured, saved, result["token"])).status_code == 200
    files = [csv_file(HEADER + REFUND), csv_file(HEADER + PURCHASE.replace(b"12.34", b"7.00"))]
    result = await preview(configured, files)
    copy = imports.copyfileobj
    archive = household_dir / "imports/dashboard"

    def fail_second(source, output):
        if len(list(archive.iterdir())) == 3:
            output.write(b"partial")
            raise OSError("Synthetic disk failure")
        copy(source, output)

    monkeypatch.setattr(imports, "copyfileobj", fail_second)
    response = await commit(configured, files, result["token"])
    assert response.status_code == 503
    assert response.json() == {"detail": "Household data unavailable. Check the local files and try again."}
    original, = archive.iterdir()
    assert original.read_bytes() == HEADER + PURCHASE
    with finance_db.session() as db:
        assert [row["amount"] for row in finance_db.read_transactions(db)] == [1234]
        assert db.execute("SELECT count(*) FROM exports").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM source_rows").fetchone()[0] == 1


async def test_chequing_balances_preserve_saved_manual_amount(configured):
    content = (
        b"Date,Amount,Description,Sub-description,Balance,Type of Transaction,Filter\n"
        b'2027-03-11,-10.00,Purchase,Store,90.00,Debit,"From date=2027-03-01, To date=2027-03-31"\n'
        b'2027-03-10,-2.00,Purchase,Store,100.00,Debit,"From date=2027-03-01, To date=2027-03-31"\n'
    )
    files = [csv_file(content, "Ultimate_Package_0012_export.csv")]
    result = await preview(configured, files)
    assert result["files"][0]["status"] == "ready"
    response = await commit(configured, files, result["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 1, "statements": 0, "skipped": 0, "review": 2}
    monthly = (await configured.get("/api/monthly")).json()["snapshot"]
    assert monthly["balances"] == {"2027-03-10": 300000, "2027-03-11": 9000}
    assert monthly["billMonths"]["2027-03"]["2"]["awaitingStatement"]
    with finance_db.session() as db:
        assert [row["amount"] for row in finance_db.read_transactions(db)] == [200, 1000]


async def test_conflicting_closing_balances_block_import(configured):
    content = (
        b"Date,Amount,Description,Sub-description,Balance,Type of Transaction,Filter\n"
        b'2027-03-11,-10.00,Purchase,Store,90.00,Debit,"From date=2027-03-01, To date=2027-03-31"\n'
    )
    name = "Ultimate_Package_0012_export.csv"
    files = [csv_file(content, name), csv_file(content.replace(b"90.00", b"88.00"), name)]
    result = await preview(configured, files)
    assert result["files"][1]["error"] == "Selected files disagree on the closing balance for the same date."
    response = await commit(configured, files, result["token"])
    assert response.status_code == 400
    assert response.json() == {"detail": "Remove the files with errors before importing."}
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)
        assert not db.execute("SELECT * FROM account_balances WHERE as_of='2027-03-11'").fetchall()


async def test_distinct_visa_numbers_cannot_share_one_account_across_files(configured):
    first = (b"Date,Description,Amount,Status,Type of Transaction,Associated card number\n"
             b"2027-03-11,Market,12.34,posted,Debit,************0012\n")
    files = [csv_file(first), csv_file(first.replace(b"************", b"XXXXXXXXXXXX"))]
    result = await preview(configured, files)
    assert [item["status"] for item in result["files"]] == ["ready", "error"]
    assert result["files"][1]["error"] == "Ambiguous Scotiabank Visa card numbers"
    response = await commit(configured, files, result["token"])
    assert response.status_code == 400
    assert response.json() == {"detail": "Remove the files with errors before importing."}
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)


async def test_existing_original_is_reused_after_database_recovery(configured, household_dir):
    archive = household_dir / "imports/dashboard"
    archive.mkdir()
    content = HEADER + PURCHASE
    original = archive / f"upload-{sha256(content).hexdigest()}.csv"
    original.write_bytes(content)
    files = [csv_file(content)]
    result = await preview(configured, files)
    response = await commit(configured, files, result["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 1, "statements": 0, "skipped": 0, "review": 1}
    assert list(archive.iterdir()) == [original]
    assert original.read_bytes() == content
    with finance_db.session() as db:
        assert [row["amount"] for row in finance_db.read_transactions(db)] == [1234]


async def test_backup_failure_prevents_import(configured, household_dir, monkeypatch):
    def fail_backup():
        raise OSError("Synthetic backup failure")

    files = [csv_file(HEADER + PURCHASE)]
    result = await preview(configured, files)
    monkeypatch.setattr(finance_db, "backup", fail_backup)
    response = await commit(configured, files, result["token"])
    assert response.status_code == 503
    assert response.json() == {"detail": "Household data unavailable. Check the local files and try again."}
    assert not list((household_dir / "imports").rglob("*.csv"))
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)
        assert not db.execute("SELECT * FROM exports").fetchall()


async def test_imports_require_same_origin_and_bounded_multipart_requests(client, monkeypatch):
    files = [csv_file(HEADER + PURCHASE)]
    for url in (PREVIEW, COMMIT):
        response = await client.post(url, files=files, headers={"Origin": ""})
        assert response.status_code == 403
        assert response.json() == {"detail": "Cross-origin request denied"}
        response = await client.post(url, files=files, headers={"Transfer-Encoding": "chunked"})
        assert response.status_code == 400
        assert response.json() == {"detail": "Invalid request size"}
    response = await client.post(PREVIEW, files=files * 21)
    assert response.status_code == 400
    assert response.json() == {"detail": "Select up to 20 files and preview them before importing."}
    monkeypatch.setattr(imports, "MAX_BATCH_BYTES", 1)
    response = await client.post(PREVIEW, files=files)
    assert response.status_code == 400
    assert response.json() == {"detail": "Choose up to 32 MiB of files at a time."}
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)


async def test_oversized_file_is_rejected_individually(configured, monkeypatch):
    monkeypatch.setattr(imports, "MAX_FILE_BYTES", 1)
    result = await preview(configured, [csv_file(HEADER + PURCHASE)])
    assert result["files"][0]["status"] == "error"
    assert result["files"][0]["error"] == "Choose a nonempty file of 8 MiB or less."
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)


async def test_unconfigured_household_cannot_import(client):
    response = await client.post(PREVIEW, files=[csv_file(HEADER + PURCHASE)])
    assert response.status_code == 409
    assert response.json() == {"detail": "Set up household accounts before importing files."}
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)
