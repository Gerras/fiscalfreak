"""Exercise review, acknowledgement and persistence of fictional first plans."""
import asyncio
import json

import pytest

import finance_db
from database import migrations
from migrations.versions import onboarding_draft

pytestmark = [pytest.mark.api, pytest.mark.anyio]

STATE = "/api/onboarding"
SAVE, REVIEW, FINISH = (f"{STATE}/{step}" for step in ("draft", "review", "finish"))


def maple():
    account = dict(id="bank", name="Chequing", kind="chequing", institution="Maple",
                   lastFour="0012", spending=True, balance="3000", balanceDate="2027-03-10",
                   closingDay="", dueDay="")
    card = dict(account, id="visa", name="Visa", kind="card", spending=False,
                balance="", balanceDate="", closingDay="5", dueDay="17")
    savings = dict(account, id="save", name="Rainy day", kind="savings", spending=False, balance="1200")
    income = dict(id="pay", name="Salary", amount="2500", accountId="bank", frequency="twice-monthly",
                  payday="", day="15", secondDay="31")
    rent = dict(id="rent", name="Rent", amount="1500", remaining="1500", due="2027-03-12",
                fundingId="bank", frequency="monthly", estimated=False, cardIds=[], awaitingStatement=False)
    internet = dict(rent, id="web", name="Internet", amount="80", remaining="80", due="2027-03-18")
    statement = dict(rent, id="card", name="Visa statement", cardIds=["visa"], awaitingStatement=True,
                     frequency="", amount="", remaining="", due="")
    service = dict(id="net", name="Internet", billId="web", paymentId="", amount="", remaining="",
                   frequency="", due="", estimated=False)
    tv = dict(service, id="tv", name="Orchard TV", billId="", paymentId="visa", amount="20",
              frequency="monthly")
    transfer = dict(id="transfer", name="Save", amount="200", remaining="200", sourceId="bank",
                    destinationId="save", due="2027-03-20")
    return dict(
        household=dict(name="Maple House", firstMonth="2027-03", cycleDay="17"),
        accounts=[account, card, savings], income=dict(answer="listed", rows=[income]),
        bills=dict(answer="listed", rows=[rent, internet, statement]),
        services=dict(answer="listed", rows=[service, tv]),
        savings=dict(answer="listed", rows=[transfer], existing="listed", reserve="500"),
    )


def cash_only():
    draft = maple()
    draft["accounts"] = [dict(draft["accounts"][0], kind="cash", lastFour="", institution="", balance="0")]
    for section in ("income", "bills", "services", "savings"):
        draft[section] = dict(answer="none", rows=[])
    draft["savings"].update(reserve="0", existing="none")
    return draft


async def save(client, draft, revision=0):
    response = await client.put(SAVE, json=dict(revision=revision, page="review", draft=draft))
    assert response.status_code == 200
    return response.json()["revision"]


async def review(client, revision):
    response = await client.get(REVIEW, params=dict(revision=revision))
    assert response.status_code == 200
    return response.json()


async def finish(client, revision, acknowledged=False):
    return await client.put(FINISH, json=dict(revision=revision, acknowledged=acknowledged))


async def test_review_requires_acknowledgement_for_missing_statement(client):
    revision = await save(client, maple())
    plan = await review(client, revision)
    assert plan["forecast_cents"] == 320000
    assert plan["income"][0]["pay_dates"] == ["2027-03-15", "2027-03-31"]
    assert plan["known_remaining_bills_cents"] == 158000
    assert plan["awaiting_statements"] == ["card"]
    assert plan["available_cents"] is None
    assert plan["requires_acknowledgement"]
    assert (await finish(client, revision)).status_code == 400
    assert (await client.get(STATE)).json()["revision"] == revision


async def test_finish_persists_plan_and_rejects_second_attempt(household_db, open_client):
    async with open_client() as client:
        revision = await save(client, maple())
        completed = await finish(client, revision, acknowledged=True)
        assert completed.status_code == 200
        assert completed.json() == dict(
            name="Maple House", accounts=3, bills=3, services=2, awaiting_statements=1,
        )

    async with open_client() as reopened:
        assert (await reopened.get(STATE)).json()["state"] == "established"
        assert (await finish(reopened, revision, acknowledged=True)).status_code == 409
        dashboard = (await reopened.get("/api/dashboard")).json()
        assert dashboard["forecast"]["monthly_equivalent"] == 10000

    with finance_db.session() as db:
        household = db.execute("SELECT name, first_month, reserve_cents FROM household").fetchone()
        assert tuple(household) == ("Maple House", "2027-03", 50000)
        accounts = db.execute("SELECT id, kind, last_four FROM plan_accounts ORDER BY position")
        assert [tuple(row) for row in accounts] == [
            ("bank", "chequing", "0012"), ("visa", "card", "0012"), ("save", "savings", "0012"),
        ]
        linked = db.execute(
            "SELECT b.id, s.id, c.amount_cents FROM bills b JOIN services s USING (commitment_id) "
            "JOIN commitments c ON c.id=b.commitment_id"
        ).fetchone()
        assert tuple(linked) == ("web", "net", 8000)
        statement = db.execute(
            "SELECT bill_id, amount_cents, remaining_cents FROM bill_months WHERE awaiting_statement"
        ).fetchone()
        assert tuple(statement) == ("card", None, None)
        contribution = db.execute(
            "SELECT source_id, destination_id, amount_cents, remaining_cents FROM contributions"
        ).fetchone()
        assert tuple(contribution) == ("bank", "save", 20000, 20000)
        assert finance_db.read_report_options(db).cycle_day == 17
        assert finance_db.read_savings(db)["plan"]["accounts"] == [{"name": "Rainy day", "amount": 120000}]
        assert finance_db.read_plans(db) == {"2027-03": dict(revision=0, plan={})}
        assert not finance_db.read_transactions(db)
        assert db.execute("SELECT 1 FROM onboarding_draft").fetchone() is None


@pytest.fixture
def partially_paid():
    draft = maple()
    draft["bills"]["rows"][0]["remaining"] = "1000"
    draft["bills"]["rows"][2].update(
        awaitingStatement=False, amount="300", remaining="300", due="2027-03-17",
    )
    draft["services"]["rows"].pop(0)
    draft["bills"]["rows"].pop(1)
    draft["savings"]["rows"][0].update(amount="480", remaining="0")
    return draft


async def test_review_counts_only_outstanding_payments(client, partially_paid):
    revision = await save(client, partially_paid)
    plan = await review(client, revision)
    assert plan["forecast_cents"] == 300000
    assert plan["available_cents"] == 120000
    assert not plan["requires_acknowledgement"]


async def test_shortfall_requires_acknowledgement_of_current_revision(client, partially_paid):
    revision = await save(client, partially_paid)
    partially_paid["accounts"][0]["balance"] = "100"
    partially_paid["accounts"].append(dict(partially_paid["accounts"][0], id="other", balance="5000"))
    new_revision = await save(client, partially_paid, revision)
    assert (await finish(client, revision, acknowledged=True)).status_code == 409
    assert (await client.get(REVIEW, params={"revision": revision})).status_code == 409

    plan = await review(client, new_revision)
    assert plan["available_cents"] == 330000
    assert plan["accounts"]["bank"]["shortfall_cents"] == 120000
    assert plan["requires_acknowledgement"]
    assert (await finish(client, new_revision)).status_code == 400
    assert (await finish(client, new_revision, acknowledged=True)).status_code == 200


@pytest.mark.parametrize("page, changes", [
    pytest.param("household", {"name": " "}, id="blank-name"),
    pytest.param("accounts", {"balance": "2."}, id="unfinished-balance"),
    pytest.param("income", {"payday": "2027-03-17"}, id="unexpected-payday"),
    pytest.param("bills", {"remaining": "1600"}, id="remaining-exceeds-total"),
    pytest.param("services", {"billId": "card"}, id="service-linked-to-statement"),
    pytest.param("savings", {"destinationId": "bank"}, id="same-source-and-destination"),
])
async def test_inconsistent_draft_returns_first_invalid_page(client, page, changes):
    draft = maple()
    target = draft[page]
    if page != "household":
        target = (target if page == "accounts" else target["rows"])[0]
    target.update(changes)
    revision = await save(client, draft)
    assert (await review(client, revision))["page"] == page
    assert (await finish(client, revision, acknowledged=True)).status_code == 400
    with finance_db.session() as db:
        assert db.execute("SELECT 1 FROM accounts").fetchone() is None


@pytest.mark.parametrize("page", ["income", "bills", "services", "savings"])
async def test_missing_answer_returns_first_incomplete_page(client, page):
    draft = cash_only()
    draft[page]["answer"] = ""
    revision = await save(client, draft)
    assert (await review(client, revision))["page"] == page
    assert (await finish(client, revision, acknowledged=True)).status_code == 400
    with finance_db.session() as db:
        assert db.execute("SELECT 1 FROM accounts").fetchone() is None


async def test_cash_only_review_returns_zero_forecast_and_available_cash(client):
    revision = await save(client, cash_only())
    plan = await review(client, revision)
    assert plan["forecast_cents"] == 0
    assert plan["available_cents"] == 0


async def test_concurrent_finish_creates_one_account(client):
    revision = await save(client, cash_only())
    responses = await asyncio.gather(finish(client, revision), finish(client, revision))
    assert sorted(response.status_code for response in responses) == [200, 409]
    assert (await client.get(STATE)).json()["state"] == "established"
    with finance_db.session() as db:
        assert db.execute("SELECT COUNT(*) FROM accounts").fetchone()[0] == 1


async def test_failed_marker_rolls_back_all_records_and_can_retry(client):
    revision = await save(client, maple())
    with finance_db.session(write=True) as db:
        db.execute("""CREATE TRIGGER fail_finish AFTER UPDATE OF state ON household
                      BEGIN SELECT RAISE(ABORT, 'failed'); END""")
    assert (await finish(client, revision, acknowledged=True)).status_code == 503
    with finance_db.session() as db:
        for table in ("accounts", "recurring", "monthly_plans", "services", "contributions", "savings_entries"):
            assert db.execute(f"SELECT 1 FROM {table}").fetchone() is None
    state = (await client.get(STATE)).json()
    assert state["state"] == "draft"
    assert state["revision"] == revision
    with finance_db.session(write=True) as db:
        db.execute("DROP TRIGGER fail_finish")
    assert (await finish(client, revision, acknowledged=True)).status_code == 200


async def test_resume_previously_saved_draft(household_dir, monkeypatch, open_client):
    old_db = household_dir / "old.db"
    monkeypatch.setattr(finance_db, "DB", old_db)
    with finance_db.engine_for(old_db, "rwc").begin() as connection:
        config = migrations._config()
        config.attributes["connection"] = connection
        migrations.command.upgrade(config, onboarding_draft.revision)
        draft = cash_only()
        payload = json.dumps(dict(household=draft["household"], accounts=draft["accounts"]))
        connection.exec_driver_sql("INSERT INTO household (id, state) VALUES (1, 'draft')")
        connection.exec_driver_sql("INSERT INTO onboarding_draft VALUES (1, 2, 'income', ?)", (payload,))
    finance_db.upgrade()
    async with open_client() as client:
        state = (await client.get(STATE)).json()
        assert state["page"] == "income"
        assert state["revision"] == 2
        assert state["draft"]["savings"]["reserve"] == ""
        assert (await review(client, 2))["page"] == "income"
