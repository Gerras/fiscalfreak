"""Exercise the HTTP contract with disposable data, including simultaneous saves."""
import asyncio
from contextlib import closing
import datetime as dt
import importlib.util
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import finance_db


ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "http://127.0.0.1:8765"


@unittest.skipUnless(importlib.util.find_spec("fastapi") and importlib.util.find_spec("httpx"),
                     "Run with the project .venv for API tests")
class DashboardAPI(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        from backend.main import app
        cls.app = app

    async def asyncSetUp(self):
        import httpx

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / "test.db"
        self.enterContext(patch.object(finance_db, "DB", path))
        with closing(finance_db.connect(path, "rwc")) as db, db:
            db.executescript(finance_db.SCHEMA)
            db.execute(f"PRAGMA user_version={finance_db.VERSION}")
            finance_db.write_plan(db, None, 3, {"accounts": [], "allocations": []})
            finance_db.write_monthly(db, {
                "asOf": "2026-01-15", "cash": 10000, "reserve": 1000,
                "remaining": [None] * 9, "history": {"2026-01": [None] * 9 + [0]},
            })
            db.execute("INSERT INTO monthly_payments VALUES (1, '2025-12', 'Confirmed')")
        self.reports = path.parent
        self.enterContext(patch("backend.main.REPORTS", self.reports))
        self.client = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url=ORIGIN, headers={"Origin": ORIGIN},
        ))

    async def test_report_amounts_and_downloads(self):
        from analyze import summary

        options = SimpleNamespace(start=None, end=None, cycle_day=26, include_pending=False,
                                  as_of=dt.date(2026, 1, 25))
        report, _ = summary([], {}, options, [
            dict(name="Annual", amount=19.99, category="Other", status="active", frequency="annual"),
        ])
        report["review_count"] = 1
        (self.reports / "summary.json").write_text(json.dumps(report), encoding="utf-8")
        review = b"id,date,description,amount_cad,review_reason\nx,2026-01-10,Market,-2.45,Refund\n"
        (self.reports / "review.csv").write_bytes(review)
        response = await self.client.get("/api/dashboard")
        data = response.json()
        self.assertEqual(data["forecast"]["items"][0]["amount"], 1999)
        self.assertEqual(data["forecast"]["annual"], 1999)
        self.assertEqual(data["review"][0]["amount"], -245)
        self.assertEqual(data["cycle_day"], 26)
        self.assertEqual(response.headers["cache-control"], "no-store")
        download = await self.client.get("/review.csv")
        self.assertEqual(download.content, review)
        self.assertIn("attachment", download.headers["content-disposition"])

    async def test_generated_schema_and_local_docs(self):
        schema = (await self.client.get("/openapi.json")).json()
        self.assertEqual(schema["info"]["title"], "FiscalFreak")
        self.assertEqual(schema, json.loads((ROOT / "openapi.json").read_text(encoding="utf-8")))
        for path in ["/api/savings", "/api/monthly"]:
            self.assertIn("409", schema["paths"][path]["put"]["responses"])
        docs = await self.client.get("/docs")
        self.assertEqual(docs.status_code, 200)
        self.assertIn("FiscalFreak API", docs.text)
        self.assertIn("/assets/fiscalfreak.png", docs.text)
        self.assertIn("/docs-assets/swagger-ui-bundle.js", docs.text)
        self.assertNotIn("https://", docs.text)

    async def test_monthly_and_legacy_share_revisions(self):
        plan = {"cash": -125, "amount-3": 1234, "remaining-3": 0, "carry-3": False}
        update = {"month": "2026-01", "revision": 0, "plan": plan}
        response = await self.client.put("/api/monthly", json=update)
        self.assertEqual(response.json(), {"revision": 1})
        old = await self.client.get("/monthly")
        self.assertEqual(old.json(), {"2026-01": {"revision": 1, "plan": plan}})
        self.assertEqual((await self.client.get("/api/monthly")).json()["plans"], old.json())
        self.assertEqual((await self.client.put("/monthly", json=update)).status_code, 409)
        update.update(revision=1, plan={})
        self.assertEqual((await self.client.put("/monthly", json=update)).json(), {"revision": 2})
        self.assertEqual((await self.client.get("/monthly")).json()["2026-01"]["plan"], {})

    async def test_savings_conflict_preserves_winner(self):
        plans = [
            {"accounts": [{"name": "Current", "amount": amount}],
             "allocations": [{"name": "Trip", "amount": 43}]}
            for amount in [-123, 555]
        ]
        results = await asyncio.gather(*(
            self.client.put("/api/savings", json={"revision": 3, "plan": plan}) for plan in plans
        ))
        codes = [response.status_code for response in results]
        self.assertEqual(sorted(codes), [200, 409])
        for path in ["/api/savings", "/savings"]:
            saved = await self.client.get(path)
            self.assertEqual(saved.json(), {"revision": 4, "plan": plans[codes.index(200)]})

    async def test_rejects_bad_amounts_and_unknown_settings(self):
        for plan in [{"cash": True}, {"reserve": -1}, {"amount-0": 0.5},
                     {"include-1": 1}, {"remaining-9": 100}, {"invented": False}]:
            response = await self.client.put("/api/monthly", json={
                "month": "2026-01", "revision": 0, "plan": plan,
            })
            self.assertIn(response.status_code, (400, 422), plan)
        self.assertEqual((await self.client.get("/monthly")).json(), {})
        for name, amount in [("", 10), ("Trip", -1), ("Trip", "100"), ("Trip", True)]:
            response = await self.client.put("/api/savings", json={
                "revision": 3, "plan": {"accounts": [], "allocations": [{"name": name, "amount": amount}]},
            })
            self.assertIn(response.status_code, (400, 422), (name, amount))
        self.assertEqual((await self.client.get("/savings")).json()["revision"], 3)

    async def test_browser_origin_and_private_data_boundaries(self):
        for headers in [{"Origin": "https://example.invalid"}, {"Sec-Fetch-Site": "cross-site"}]:
            response = await self.client.put("/api/savings", headers=headers, json={
                "revision": 3, "plan": {"accounts": [], "allocations": []},
            })
            self.assertEqual(response.status_code, 403)
        self.assertEqual((await self.client.get("/savings")).json()["revision"], 3)
        for path in ["/finance.db", "/imports/", "/config/savings.json", "/backups/",
                     "/data/finance.db", "/config/household.local.json", "/.env"]:
            self.assertEqual((await self.client.get(path)).status_code, 404)
