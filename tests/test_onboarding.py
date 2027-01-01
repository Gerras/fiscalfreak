"""Exercise the local setup API with disposable databases and unfinished text."""
import asyncio

import pytest

import finance_db
import portable_backup
from database import migrations
from migrations.versions import planning_records

pytestmark = [pytest.mark.api, pytest.mark.anyio]

STATE = "/api/onboarding"
SAVE = "/api/onboarding/draft"
RESTORE = "/api/onboarding/restore"


def submission():
    account = dict(id="bank-1", name="", kind="chequing", institution="Érable",
                   provider="", lastFour="0012", spending=True, balance=" 25.", balanceDate="2027-",
                   closingDay="", dueDay="")
    return dict(revision=0, page="accounts", draft=dict(
        income=dict(answer="", rows=[]), bills=dict(answer="", rows=[]), services=dict(answer="", rows=[]),
        savings=dict(answer="", existing="", reserve="", rows=[]),
        household=dict(name=" Maple ", firstMonth="2027-03", cycleDay=""),
        accounts=[account, dict(account, id="bank-2", balance="0", spending=False)],
    ))


async def assert_state(client, state):
    response = await client.get(STATE)
    assert response.status_code == 200
    assert response.json() == dict(state=state, revision=0, page="household", draft=None)


async def test_resume_after_reopen_and_dashboard_edit(household_db, open_client):
    data = submission()
    # Older clients sent only the household and accounts. New sections start unanswered.
    draft = data["draft"]
    accounts = [dict(row) for row in draft["accounts"]]
    for row in accounts:
        row.pop("provider")
    legacy = dict(data, draft=dict(household=draft["household"], accounts=accounts))
    async with open_client() as client:
        await assert_state(client, "pristine")
        response = await client.put(SAVE, json=legacy)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert response.json() == dict(data, state="draft", revision=1)
        assert (await client.get("/api/dashboard")).status_code == 200
        with finance_db.session() as db:
            for table in ("accounts", "plan_accounts", "transactions", "account_balances"):
                assert db.execute(f"SELECT 1 FROM {table}").fetchone() is None

    assert finance_db.update_plan(None, 0, {
        "accounts": [{"name": "Savings", "amount": 100}], "allocations": [],
    })
    async with open_client() as reopened:
        assert (await reopened.get(STATE)).json() == response.json()
        data["draft"]["accounts"].reverse()
        data.update(revision=1, page="income")
        assert (await reopened.put(SAVE, json=data)).json() == dict(data, state="draft", revision=2)
        assert (await reopened.put(SAVE, json=data)).status_code == 409
        assert (await reopened.get("/api/savings")).json()["revision"] == 1


@pytest.fixture
def linked_draft():
    data = submission()
    data["draft"].update(
        income=dict(answer="listed", rows=[dict(
            id="salary", name="Pay", accountId="bank-1", frequency="twice-monthly",
            amount="2500.", day="15", secondDay="31", payday="",
        )]),
        bills=dict(answer="listed", rows=[dict(
            id="internet", name="Internet", fundingId="bank-1", cardIds=[],
            awaitingStatement=False, amount="80.00", remaining="0", due="2027-03-",
            frequency="monthly", estimated=False,
        )]),
        services=dict(answer="listed", rows=[dict(
            id="service", name="Internet", billId="internet", paymentId="",
            amount="", remaining="", due="", frequency="", estimated=False,
        )]),
    )
    return data


async def test_resume_plan_sections_with_partial_text_and_stable_links(client, linked_draft):
    for revision, page in enumerate(("income", "bills", "services", "savings")):
        update = dict(linked_draft, page=page, revision=revision)
        response = await client.put(SAVE, json=update)
        assert response.status_code == 200
        expected = dict(update, state="draft", revision=revision + 1)
        assert response.json() == expected
        assert (await client.get(STATE)).json() == expected


async def test_duplicate_bill_id_preserves_saved_links(client, linked_draft):
    saved = await client.put(SAVE, json=linked_draft)
    assert saved.status_code == 200
    linked_draft["draft"]["bills"]["rows"] *= 2
    invalid = dict(linked_draft, revision=1, page="bills")
    response = await client.put(SAVE, json=invalid)
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid plan"}
    assert (await client.get(STATE)).json() == saved.json()


async def test_two_tabs_cannot_save_same_revision(client):
    first = submission()
    second = dict(first, page="household")
    responses = await asyncio.gather(client.put(SAVE, json=first), client.put(SAVE, json=second))
    codes = [response.status_code for response in responses]
    assert sorted(codes) == [200, 409]
    winner = [first, second][codes.index(200)]
    saved = dict(winner, state="draft", revision=1)
    assert responses[codes.index(200)].json() == saved
    assert (await client.get(STATE)).json() == saved


@pytest.mark.parametrize("changes", [
    pytest.param({"revision": True}, id="boolean-revision"),
    pytest.param({"revision": -1}, id="negative-revision"),
    pytest.param({"page": "invalid"}, id="unknown-page"),
    pytest.param({"passphrase": "private"}, id="extra-passphrase"),
])
async def test_invalid_submission_is_rejected_without_echoing_values(client, changes):
    response = await client.put(SAVE, json={**submission(), **changes})
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid plan"}
    await assert_state(client, "pristine")


@pytest.mark.parametrize("changes", [
    pytest.param({"file": "private"}, id="extra-file"),
    pytest.param({"household": {"name": "private"}}, id="incomplete-household"),
])
async def test_invalid_draft_is_rejected_without_echoing_values(client, changes):
    data = submission()
    data["draft"].update(changes)
    response = await client.put(SAVE, json=data)
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid plan"}
    await assert_state(client, "pristine")


@pytest.mark.parametrize("changes", [
    pytest.param({"id": " "}, id="blank-id"),
    pytest.param({"id": "bank:demo*0012"}, id="reserved-legacy-id"),
    pytest.param({"id": "x" * 65}, id="long-id"),
    pytest.param({"balance": 1.23}, id="numeric-balance"),
    pytest.param({"spending": 1}, id="numeric-spending"),
    pytest.param({"kind": "unknown"}, id="unknown-kind"),
    pytest.param({"lastFour": "12345"}, id="five-digits"),
    pytest.param({"name": "x" * 121}, id="long-name"),
    pytest.param({"secret": "private"}, id="extra-secret"),
])
async def test_invalid_account_is_rejected_without_echoing_values(client, changes):
    data = submission()
    row = data["draft"]["accounts"][0]
    data["draft"]["accounts"] = [{**row, **changes}]
    response = await client.put(SAVE, json=data)
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid plan"}
    await assert_state(client, "pristine")


@pytest.mark.parametrize("count", [
    pytest.param(2, id="duplicate-ids"),
    pytest.param(101, id="too-many-accounts"),
])
async def test_invalid_account_list_preserves_pristine_state(client, count):
    data = submission()
    row = data["draft"]["accounts"][0]
    data["draft"]["accounts"] = [row, row] if count == 2 else [
        dict(row, id=f"bank-{n}") for n in range(count)
    ]
    response = await client.put(SAVE, json=data)
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid plan"}
    await assert_state(client, "pristine")


async def test_failed_initial_insert_rolls_back_marker_and_can_retry(client):
    with finance_db.session(write=True) as db:
        db.execute("""CREATE TRIGGER fail_save AFTER INSERT ON onboarding_draft
                      BEGIN SELECT RAISE(ABORT, 'failed'); END""")
    assert (await client.put(SAVE, json=submission())).status_code == 503
    await assert_state(client, "pristine")
    with finance_db.session(write=True) as db:
        db.execute("DROP TRIGGER fail_save")
    assert (await client.put(SAVE, json=submission())).status_code == 200


async def test_missing_draft_fails_closed(client):
    with finance_db.session(write=True) as db:
        db.execute("INSERT INTO household (id, state) VALUES (1, 'draft')")
    assert (await client.get(STATE)).status_code == 503
    assert (await client.put(SAVE, json=submission())).status_code == 503


async def test_draft_blocks_demo_and_restore(client):
    saved = await client.put(SAVE, json=submission())
    assert saved.status_code == 200
    with pytest.raises(ValueError, match="empty database"):
        finance_db.initialize("seed-demo")
    with pytest.raises(ValueError, match="empty household"):
        portable_backup.ensure_empty()
    response = await client.put(RESTORE, files={"backup": ("plan.hfb", b"data")},
                                data={"passphrase": "fictional"})
    assert response.status_code == 409
    assert response.json() == {"detail": "Restore requires an empty household and a matching or absent profile."}
    assert (await client.get(STATE)).json() == saved.json()


@pytest.mark.parametrize("headers, status, detail", [
    pytest.param({"Origin": "http://example.test"}, 403, "Cross-origin request denied", id="foreign-origin"),
    pytest.param({"Origin": ""}, 403, "Cross-origin request denied", id="missing-origin"),
    pytest.param({"Content-Type": "application/json"}, 403, "Expected same-origin request", id="wrong-type"),
    pytest.param({"Content-Length": "1074790401"}, 400, "Invalid request size", id="oversized"),
    pytest.param({"Content-Length": "0"}, 400, "Invalid request size", id="empty"),
    pytest.param({"Transfer-Encoding": "chunked"}, 400, "Invalid request size", id="chunked"),
])
async def test_restore_rejects_untrusted_or_unbounded_uploads(client, headers, status, detail):
    response = await client.put(RESTORE, files={"backup": ("plan.hfb", b"data")},
                                data={"passphrase": "fictional"}, headers=headers)
    assert response.status_code == status
    assert response.json() == {"detail": detail}
    await assert_state(client, "pristine")


async def test_other_tab_cannot_save_during_restore(client):
    started = asyncio.Event()
    finish = asyncio.Event()

    async def upload():
        started.set()
        await finish.wait()
        yield b"invalid"

    restore = asyncio.create_task(client.put(RESTORE, content=upload(), headers={
        "Content-Type": "multipart/form-data; boundary=backup", "Content-Length": "7",
    }))
    await asyncio.wait_for(started.wait(), timeout=5)
    try:
        response = await client.put(SAVE, json=submission())
        assert response.status_code == 409
        assert response.json() == {"detail": "Household busy. Wait for other requests to finish."}
        assert (await client.get("/openapi.json")).status_code == 200
    finally:
        finish.set()
        assert (await restore).status_code == 400
    await assert_state(client, "pristine")


async def test_demo_is_read_only_for_onboarding(client, household_db):
    finance_db.initialize("seed-demo")
    await assert_state(client, "demo")
    original = household_db.read_bytes()
    assert (await client.put(SAVE, json=submission())).status_code == 409
    assert household_db.read_bytes() == original


async def test_populated_legacy_database_without_marker_is_established(client):
    with finance_db.session(write=True) as db:
        db.execute("INSERT INTO accounts VALUES ('bank')")
    await assert_state(client, "established")
    assert (await client.put(SAVE, json=submission())).status_code == 409


async def test_upgrade_preserves_established_household(household_dir, monkeypatch, open_client):
    old_db = household_dir / "old.db"
    monkeypatch.setattr(finance_db, "DB", old_db)
    with finance_db.engine_for(old_db, "rwc").begin() as connection:
        config = migrations._config()
        config.attributes["connection"] = connection
        migrations.command.upgrade(config, planning_records.revision)
        connection.exec_driver_sql("INSERT INTO household VALUES (1, 'established', '2027-03', 123)")
    finance_db.upgrade()
    original = old_db.read_bytes()
    finance_db.upgrade()
    assert old_db.read_bytes() == original
    async with open_client() as client:
        await assert_state(client, "established")
        assert (await client.put(SAVE, json=submission())).status_code == 409
    with finance_db.session() as db:
        row = db.execute("SELECT id, state, first_month, reserve_cents FROM household").fetchone()
        assert tuple(row) == (1, "established", "2027-03", 123)
        assert db.execute("SELECT 1 FROM onboarding_draft").fetchone() is None
