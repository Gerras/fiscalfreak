"""Synthetic first plans exercised through the saved-draft API."""
import asyncio
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import finance_db
from database import migrations
from migrations.versions import onboarding_draft
from settings import EXAMPLE_PATH

ORIGIN = "http://127.0.0.1:8765"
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


@unittest.skipUnless(importlib.util.find_spec("fastapi") and importlib.util.find_spec("httpx"),
                     "Run with the project .venv for API tests")
class FinishAPI(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import httpx
        from backend.main import app

        folder = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(finance_db, "DATA_DIR", folder))
        self.enterContext(patch.object(finance_db, "DB", folder / "finance.db"))
        self.enterContext(patch("settings.HOUSEHOLD_PATH", EXAMPLE_PATH))
        finance_db.initialize("init")
        self.client = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=ORIGIN, headers={"Origin": ORIGIN},
        ))

    async def save(self, draft, revision=0):
        response = await self.client.put(SAVE, json=dict(revision=revision, page="review", draft=draft))
        self.assertEqual(response.status_code, 200)
        return response.json()["revision"]

    async def review(self, revision):
        response = await self.client.get(REVIEW, params=dict(revision=revision))
        self.assertEqual(response.status_code, 200)
        return response.json()

    async def finish(self, revision, acknowledged=False):
        return await self.client.put(FINISH, json=dict(revision=revision, acknowledged=acknowledged))

    async def test_maple_review_acknowledgement_and_reopen(self):
        revision = await self.save(maple())
        review = await self.review(revision)
        self.assertEqual(review["forecast_cents"], 320000)
        self.assertEqual(review["income"][0]["pay_dates"], ["2027-03-15", "2027-03-31"])
        self.assertEqual(review["known_remaining_bills_cents"], 158000)
        self.assertEqual(review["awaiting_statements"], ["card"])
        self.assertIsNone(review["available_cents"])
        self.assertTrue(review["requires_acknowledgement"])
        self.assertEqual((await self.finish(revision)).status_code, 400)
        completed = await self.finish(revision, True)
        self.assertEqual(completed.json(), dict(
            name="Maple House", accounts=3, bills=3, services=2, awaiting_statements=1,
        ))
        self.assertEqual((await self.client.get(STATE)).json()["state"], "established")
        self.assertEqual((await self.finish(revision, True)).status_code, 409)
        with finance_db.session() as db:
            self.assertEqual(tuple(db.execute(
                "SELECT name, first_month, reserve_cents FROM household"
            ).fetchone()), ("Maple House", "2027-03", 50000))
            self.assertEqual([tuple(row) for row in db.execute(
                "SELECT id, kind, last_four FROM plan_accounts ORDER BY position"
            )], [("bank", "chequing", "0012"), ("visa", "card", "0012"), ("save", "savings", "0012")])
            self.assertEqual(tuple(db.execute(
                "SELECT b.id, s.id, c.amount_cents FROM bills b JOIN services s USING (commitment_id) "
                "JOIN commitments c ON c.id=b.commitment_id"
            ).fetchone()), ("web", "net", 8000))
            self.assertEqual(tuple(db.execute(
                "SELECT bill_id, amount_cents, remaining_cents FROM bill_months WHERE awaiting_statement"
            ).fetchone()), ("card", None, None))
            self.assertEqual(tuple(db.execute(
                "SELECT source_id, destination_id, amount_cents, remaining_cents FROM contributions"
            ).fetchone()), ("bank", "save", 20000, 20000))
            self.assertEqual(finance_db.read_report_options(db).cycle_day, 17)
            self.assertEqual(finance_db.read_savings(db)["plan"]["accounts"], [{"name": "Rainy day", "amount": 120000}])
            self.assertEqual(finance_db.read_plans(db), {"2027-03": dict(revision=0, plan={})})
            self.assertFalse(finance_db.read_transactions(db))
            self.assertIsNone(db.execute("SELECT 1 FROM onboarding_draft").fetchone())
        self.assertEqual((await self.client.get("/api/dashboard")).json()["forecast"]["monthly_equivalent"], 10000)

    async def test_partial_payments_and_stale_acknowledgement(self):
        draft = maple()
        draft["bills"]["rows"][0]["remaining"] = "1000"
        draft["bills"]["rows"][2].update(awaitingStatement=False, amount="300", remaining="300", due="2027-03-17")
        draft["services"]["rows"].pop(0)
        draft["bills"]["rows"].pop(1)
        draft["savings"]["rows"][0].update(amount="480", remaining="0")
        revision = await self.save(draft)
        review = await self.review(revision)
        self.assertEqual(review["forecast_cents"], 300000)
        self.assertEqual(review["available_cents"], 120000)
        self.assertFalse(review["requires_acknowledgement"])
        draft["accounts"][0]["balance"] = "100"
        draft["accounts"].append(dict(draft["accounts"][0], id="other", balance="5000"))
        new_revision = await self.save(draft, revision)
        self.assertEqual((await self.finish(revision, True)).status_code, 409)
        self.assertEqual((await self.client.get(REVIEW, params=dict(revision=revision))).status_code, 409)
        review = await self.review(new_revision)
        self.assertEqual(review["available_cents"], 330000)
        self.assertEqual(review["accounts"]["bank"]["shortfall_cents"], 120000)
        self.assertTrue(review["requires_acknowledgement"])
        self.assertEqual((await self.finish(new_revision)).status_code, 400)
        self.assertEqual((await self.finish(new_revision, True)).status_code, 200)

    async def test_incomplete_and_inconsistent_draft_returns_first_page(self):
        revision = 0
        for page, updates in (
            ("household", dict(name=" ")), ("accounts", dict(balance="2.")),
            ("income", dict(payday="2027-03-17")), ("bills", dict(remaining="1600")),
            ("services", dict(billId="card")), ("savings", dict(destinationId="bank")),
        ):
            draft = maple()
            target = draft[page]
            if page != "household":
                target = (target if page == "accounts" else target["rows"])[0]
            target.update(updates)
            revision = await self.save(draft, revision)
            self.assertEqual((await self.review(revision))["page"], page)
            self.assertEqual((await self.finish(revision, True)).status_code, 400)
        for page in ("income", "bills", "services", "savings"):
            draft = cash_only()
            draft[page]["answer"] = ""
            revision = await self.save(draft, revision)
            self.assertEqual((await self.review(revision))["page"], page)
            self.assertEqual((await self.finish(revision, True)).status_code, 400)
        with finance_db.session() as db:
            self.assertIsNone(db.execute("SELECT 1 FROM accounts").fetchone())

    async def test_zero_and_none_concurrent_finish(self):
        revision = await self.save(cash_only())
        review = await self.review(revision)
        self.assertEqual(review["forecast_cents"], 0)
        self.assertEqual(review["available_cents"], 0)
        responses = await asyncio.gather(self.finish(revision), self.finish(revision))
        self.assertCountEqual([response.status_code for response in responses], [200, 409])
        with finance_db.session() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM accounts").fetchone()[0], 1)

    async def test_failed_marker_rolls_back_all_records_and_can_retry(self):
        revision = await self.save(maple())
        with finance_db.session(write=True) as db:
            db.execute("""CREATE TRIGGER fail_finish AFTER UPDATE OF state ON household
                          BEGIN SELECT RAISE(ABORT, 'failed'); END""")
        self.assertEqual((await self.finish(revision, True)).status_code, 503)
        with finance_db.session(write=True) as db:
            for table in ("accounts", "recurring", "monthly_plans", "services", "contributions", "savings_entries"):
                self.assertIsNone(db.execute(f"SELECT 1 FROM {table}").fetchone())
            db.execute("DROP TRIGGER fail_finish")
        self.assertEqual((await self.client.get(STATE)).json()["revision"], revision)
        self.assertEqual((await self.finish(revision, True)).status_code, 200)

    async def test_resume_previously_saved_draft(self):
        self.enterContext(patch.object(finance_db, "DB", finance_db.DATA_DIR / "old.db"))
        with finance_db.engine_for(finance_db.DB, "rwc").begin() as connection:
            config = migrations._config()
            config.attributes["connection"] = connection
            migrations.command.upgrade(config, onboarding_draft.revision)
            draft = cash_only()
            payload = json.dumps(dict(household=draft["household"], accounts=draft["accounts"]))
            connection.exec_driver_sql("INSERT INTO household (id, state) VALUES (1, 'draft')")
            connection.exec_driver_sql("INSERT INTO onboarding_draft VALUES (1, 2, 'income', ?)", (payload,))
        finance_db.upgrade()
        state = (await self.client.get(STATE)).json()
        self.assertEqual(state["page"], "income")
        self.assertEqual(state["revision"], 2)
        self.assertEqual(state["draft"]["savings"]["reserve"], "")
        self.assertEqual((await self.review(2))["page"], "income")
