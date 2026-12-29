"""Exercise the local setup API with disposable databases and unfinished text."""
import asyncio
import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import finance_db
import portable_backup
from database import migrations
from migrations.versions import planning_records
from settings import EXAMPLE_PATH

ORIGIN = "http://127.0.0.1:8765"
STATE = "/api/onboarding"
SAVE = "/api/onboarding/draft"


def submission():
    account = dict(id="bank-1", name="", kind="chequing", institution="Érable",
                   lastFour="0012", spending=True, balance=" 25.", balanceDate="2027-",
                   closingDay="", dueDay="")
    return dict(revision=0, page="accounts", draft=dict(
        income=dict(answer="", rows=[]), bills=dict(answer="", rows=[]), services=dict(answer="", rows=[]),
        savings=dict(answer="", existing="", reserve="", rows=[]),
        household=dict(name=" Maple ", firstMonth="2027-03", cycleDay=""),
        accounts=[account, dict(account, id="bank-2", balance="0", spending=False)],
    ))


@unittest.skipUnless(importlib.util.find_spec("fastapi") and importlib.util.find_spec("httpx"),
                     "Run with the project .venv for API tests")
class OnboardingAPI(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(finance_db, "DATA_DIR", folder))
        self.enterContext(patch.object(finance_db, "DB", folder / "finance.db"))
        self.enterContext(patch.object(portable_backup, "DATA_DIR", folder))
        self.enterContext(patch("settings.HOUSEHOLD_PATH", EXAMPLE_PATH))
        finance_db.initialize("init")
        self.client = await self.open_client()

    async def open_client(self):
        import httpx
        from backend.main import app

        return await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=ORIGIN, headers={"Origin": ORIGIN},
        ))

    async def assert_state(self, state):
        response = await self.client.get(STATE)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), dict(state=state, revision=0, page="household", draft=None))

    async def test_resume_after_reopen_and_dashboard_edit(self):
        await self.assert_state("pristine")
        data = submission()
        response = await self.client.put(SAVE, json=data)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(response.json(), dict(data, state="draft", revision=1))
        self.assertEqual((await self.client.get("/api/dashboard")).status_code, 200)
        with finance_db.session() as db:
            for table in ("accounts", "plan_accounts", "transactions", "account_balances"):
                self.assertIsNone(db.execute(f"SELECT 1 FROM {table}").fetchone())

        await self.client.aclose()
        self.assertTrue(finance_db.update_plan(None, 0, {
            "accounts": [{"name": "Savings", "amount": 100}], "allocations": [],
        }))
        self.client = await self.open_client()
        self.assertEqual((await self.client.get(STATE)).json(), response.json())
        data["draft"]["accounts"].reverse()
        data.update(revision=1, page="income")
        self.assertEqual((await self.client.put(SAVE, json=data)).json(),
                         dict(data, state="draft", revision=2))
        self.assertEqual((await self.client.put(SAVE, json=data)).status_code, 409)
        self.assertEqual((await self.client.get("/api/savings")).json()["revision"], 1)

    async def test_resume_plan_sections_with_partial_text_and_stable_links(self):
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
        for revision, page in enumerate(("income", "bills", "services", "savings")):
            data.update(page=page, revision=revision)
            response = await self.client.put(SAVE, json=data)
            self.assertEqual(response.status_code, 200)
            self.assertEqual((await self.client.get(STATE)).json(),
                             dict(data, state="draft", revision=revision + 1))

        data["draft"]["bills"]["rows"] *= 2
        data["revision"] += 1
        self.assertEqual((await self.client.put(SAVE, json=data)).status_code, 400)
        self.assertEqual((await self.client.get(STATE)).json(), response.json())

    async def test_two_tabs_cannot_save_same_revision(self):
        first = submission()
        second = dict(first, page="household")
        responses = await asyncio.gather(self.client.put(SAVE, json=first),
                                        self.client.put(SAVE, json=second))
        self.assertCountEqual([r.status_code for r in responses], [200, 409])
        saved = next(r for r in responses if r.status_code == 200)
        self.assertEqual((await self.client.get(STATE)).json(), saved.json())

    async def test_invalid_inputs_are_rejected_without_echoing_values(self):
        data = submission()
        draft = data["draft"]
        row = draft["accounts"][0]
        invalid = [
            dict(data, revision=True), dict(data, revision=-1), dict(data, page="invalid"),
            dict(data, passphrase="private"), dict(data, draft=dict(draft, file="private")),
            dict(data, draft=dict(draft, household=dict(name="private"))),
            dict(data, draft=dict(draft, accounts=[row, row])),
            dict(data, draft=dict(draft, accounts=[dict(row, id=f"bank-{n}") for n in range(101)])),
        ]
        for fields in (dict(id=" "), dict(id="x" * 65), dict(balance=1.23), dict(spending=1),
                       dict(kind="unknown"), dict(lastFour="12345"), dict(name="x" * 121),
                       dict(secret="private")):
            invalid.append(dict(data, draft=dict(draft, accounts=[dict(row, **fields)])))
        for item in invalid:
            with self.subTest(item=item):
                response = await self.client.put(SAVE, json=item)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {"detail": "Invalid plan"})
        await self.assert_state("pristine")

    async def test_failed_initial_insert_rolls_back_marker_and_can_retry(self):
        with finance_db.session(write=True) as db:
            db.execute("""CREATE TRIGGER fail_save AFTER INSERT ON onboarding_draft
                          BEGIN SELECT RAISE(ABORT, 'failed'); END""")
        self.assertEqual((await self.client.put(SAVE, json=submission())).status_code, 503)
        await self.assert_state("pristine")
        with finance_db.session(write=True) as db:
            db.execute("DROP TRIGGER fail_save")
        self.assertEqual((await self.client.put(SAVE, json=submission())).status_code, 200)

    async def test_missing_draft_fails_closed(self):
        with finance_db.session(write=True) as db:
            db.execute("INSERT INTO household (id,state) VALUES (1, 'draft')")
        self.assertEqual((await self.client.get(STATE)).status_code, 503)
        self.assertEqual((await self.client.put(SAVE, json=submission())).status_code, 503)

    async def test_draft_blocks_demo_and_restore(self):
        saved = await self.client.put(SAVE, json=submission())
        with self.assertRaisesRegex(ValueError, "empty database"):
            finance_db.initialize("seed-demo")
        with self.assertRaisesRegex(ValueError, "empty household"):
            portable_backup.ensure_empty()
        self.assertEqual((await self.client.get(STATE)).json(), saved.json())

    async def test_demo_is_read_only_for_onboarding(self):
        finance_db.initialize("seed-demo")
        await self.assert_state("demo")
        original = finance_db.DB.read_bytes()
        self.assertEqual((await self.client.put(SAVE, json=submission())).status_code, 409)
        self.assertEqual(finance_db.DB.read_bytes(), original)

    async def test_populated_legacy_database_without_marker_is_established(self):
        with finance_db.session(write=True) as db:
            db.execute("INSERT INTO accounts VALUES ('bank')")
        await self.assert_state("established")
        self.assertEqual((await self.client.put(SAVE, json=submission())).status_code, 409)

    async def test_upgrade_preserves_established_household(self):
        self.enterContext(patch.object(finance_db, "DB", finance_db.DATA_DIR / "old.db"))
        with finance_db.engine_for(finance_db.DB, "rwc").begin() as connection:
            config = migrations._config()
            config.attributes["connection"] = connection
            migrations.command.upgrade(config, planning_records.revision)
            connection.exec_driver_sql("INSERT INTO household VALUES (1, 'established', '2027-03', 123)")
        finance_db.upgrade()
        original = finance_db.DB.read_bytes()
        finance_db.upgrade()
        self.assertEqual(finance_db.DB.read_bytes(), original)
        await self.assert_state("established")
        self.assertEqual((await self.client.put(SAVE, json=submission())).status_code, 409)
        with finance_db.session() as db:
            self.assertEqual(tuple(db.execute("SELECT id,state,first_month,reserve_cents FROM household").fetchone()),
                             (1, "established", "2027-03", 123))
            self.assertIsNone(db.execute("SELECT 1 FROM onboarding_draft").fetchone())
