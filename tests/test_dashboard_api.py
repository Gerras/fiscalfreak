"""Exercise the HTTP contract with disposable data, including simultaneous saves."""
import asyncio
import csv
import datetime as dt
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import finance_db
from database import migrations
from database.connection import engine_for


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
        with engine_for(path, "rwc").begin() as connection:
            migrations.upgrade(connection)
            db = connection.connection.driver_connection
            finance_db.write_plan(db, None, 3, {"accounts": [], "allocations": []})
            finance_db.write_monthly(db, {
                "asOf": "2026-01-15", "cash": 10000, "reserve": 1000,
                "remaining": [None] * 9, "history": {"2026-01": [None] * 9 + [0]},
            })
            db.execute("INSERT INTO monthly_payments VALUES (1, '2025-12', 'Confirmed')")
        self.data = path.parent
        self.enterContext(patch.object(finance_db, "DATA_DIR", self.data))
        self.client = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url=ORIGIN, headers={"Origin": ORIGIN},
        ))

    async def test_dashboard_and_downloads_read_sqlite_without_report_files(self):
        from analyze import classify, ingest, summary

        source = self.data / "input.csv"
        source.write_text(
            "date,account,merchant,amount,status,kind,coverage_start,coverage_end\n"
            "2026-01-03,card,Digital,2.45,posted,expense,2026-01-01,2026-02-28\n"
            "2026-01-20,card,Digital,2.45,posted,expense,2026-01-01,2026-02-28\n"
            "2026-01-21,card,Market,-1.25,posted,refund,2026-01-01,2026-02-28\n"
            "2026-01-22,card,Market,3.00,pending,expense,2026-01-01,2026-02-28\n"
            "2026-01-23,card,Payment,-4.90,posted,transfer,2026-01-01,2026-02-28\n"
            "2026-02-02,card,Market,9.00,posted,expense,2026-01-01,2026-02-28\n",
            encoding="utf-8")
        recurring = [dict(name="Annual", amount=19.99, category="Other",
                          status="active", frequency="annual")]
        options = finance_db.ReportOptions(start=dt.date(2026, 1, 18), end=dt.date(2026, 1, 31),
                                           cycle_day=17, include_pending=True, as_of=dt.date(2026, 1, 25))
        with finance_db.transaction(write=True) as connection:
            db = connection.connection.driver_connection
            rows, coverage = ingest([source], db)
            for row in rows:
                classify(row, [dict(pattern="digital", category="One-time digital purchases"),
                               dict(pattern="market", category="Groceries")])
            summary(rows, coverage, finance_db.ReportOptions(), recurring)
            finance_db.save_transactions(db, rows)
            finance_db.write_rules(connection, "recurring", recurring)
            finance_db.save_report_options(db, options)
        source.unlink()
        original = finance_db.DB.read_bytes()
        response = await self.client.get("/api/dashboard")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["forecast"]["items"][0]["amount"], 1999)
        self.assertEqual(data["forecast"]["annual"], 1999)
        self.assertEqual(data["forecast"]["as_of"], "2026-01-25")
        self.assertEqual(data["coverage"]["card"], [["2026-01-01", "2026-02-28"]])
        self.assertEqual(data["cycle_day"], 17)
        self.assertEqual(data["net"], 420)
        self.assertEqual(data["periods"]["2026-02"]["excluded"], {"transfer": -490})
        self.assertEqual(data["periods"]["2026-02"]["groceries"], {"market": 175})
        # The selected window covers only the January portion of the February cycle.
        spending = (await self.client.get("/api/spending?period=2026-02")).json()
        self.assertEqual(spending["period"], "2026-02")
        self.assertEqual([r["amount"] for r in spending["transactions"]], [245, -125, 300])
        self.assertEqual(spending["transactions"][-1]["status"], "pending")
        self.assertEqual(sum(r["amount"] for r in spending["transactions"]), data["net"])
        outside = await self.client.get("/api/spending?period=2026-01")
        self.assertEqual(outside.json()["transactions"], [])
        self.assertEqual(data["review_count"], 1)
        self.assertNotIn("review", data)
        queue = (await self.client.get("/api/review")).json()
        self.assertEqual(queue["total_count"], data["review_count"])
        self.assertIn("Repeat one-time purchase", queue["items"][0]["review_reason"])
        page = (await self.client.get("/api/spending/transactions?period=2026-02&page_size=1")).json()
        self.assertEqual((page["filtered_net_cents"], page["total_count"]), (420, 3))
        totals = (await self.client.get("/api/spending/summary?period=2026-02")).json()
        self.assertEqual(totals["largest"]["status"], "pending")
        self.assertEqual(sum(totals["daily"].values()), 420)
        self.assertEqual(response.headers["cache-control"], "no-store")
        review = await self.client.get("/review.csv")
        self.assertIn("attachment", review.headers["content-disposition"])
        flagged = list(csv.DictReader(review.text.splitlines()))
        self.assertEqual([row["id"] for row in flagged], [queue["items"][0]["id"]])
        self.assertEqual(flagged[0]["sources"], "input.csv")
        ledger = await self.client.get("/ledger.csv")
        exported = list(csv.DictReader(ledger.text.splitlines()))
        self.assertEqual([row["amount_cad"] for row in exported], ["2.45", "-1.25", "3.00", "-4.90"])
        self.assertEqual(finance_db.DB.read_bytes(), original)
        self.assertFalse((self.data / "reports").exists())

        # Committed changes must be visible without running the analyzer.
        with finance_db.transaction(write=True) as connection:
            finance_db.save_report_options(connection.connection.driver_connection, finance_db.ReportOptions())
            finance_db.write_rules(connection, "recurring", [])
        refreshed = (await self.client.get("/api/dashboard")).json()
        self.assertIsNone(refreshed["cycle_day"])
        self.assertEqual(refreshed["forecast"]["annual"], 0)
        self.assertEqual(refreshed["net"], 1265)
        self.assertEqual(refreshed["periods"]["2026-01"]["pending"], 300)
        january = await self.client.get("/api/spending?period=2026-01")
        self.assertEqual([r["amount"] for r in january.json()["transactions"]], [245, 245, -125])

    async def test_spending_reconciles_cycles_and_preserves_duplicates(self):
        from analyze import classify, ingest, summary

        source = self.data / "synthetic.csv"
        source.write_text(
            "date,account,merchant,amount,status,kind\n"
            "2025-12-17,a,Cafe,3.00,posted,expense\n"
            "2025-12-18,a,Cafe,4.25,posted,expense\n"
            "2025-12-18,a,Cafe,4.25,posted,expense\n"
            "2025-12-19,a,Rewards,-2.00,posted,reward\n"
            "2025-12-20,b,Income,-300.00,posted,income\n"
            "2025-12-21,b,Unknown,7.99,posted,review\n"
            "2025-12-22,b,Card payment,100.00,posted,transfer\n"
            "2026-01-17,b,Store,-11.50,posted,refund\n"
            "2026-01-18,a,Cafe,1.00,posted,expense\n", encoding="utf-8")
        with finance_db.session(write=True) as db:
            rows, coverage = ingest([source], db)
            for row in rows:
                classify(row, [dict(pattern="cafe", merchant="Sample Cafe", category="Dining")])
            summary(rows, coverage, finance_db.ReportOptions(), [])
            finance_db.save_transactions(db, rows)
            finance_db.save_report_options(db, finance_db.ReportOptions(cycle_day=17))

        before = finance_db.DB.read_bytes()
        periods = (await self.client.get("/api/dashboard")).json()["periods"]
        self.assertEqual(periods["2026-01"]["total"], -300)
        for period, totals in periods.items():
            response = await self.client.get("/api/spending", params={"period": period})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["cache-control"], "no-store")
            transactions = response.json()["transactions"]
            self.assertEqual(sum(row["amount"] for row in transactions), totals["total"])
            if period == "2026-01":
                self.assertEqual([row["amount"] for row in transactions], [425, 425, -1150])
                self.assertEqual(len({row["id"] for row in transactions}), 3)
                self.assertEqual(transactions[0], {
                    "id": transactions[0]["id"], "date": "2025-12-18", "account": "a",
                    "merchant": "Sample Cafe", "description": "cafe", "amount": 425,
                    "category": "Dining", "kind": "expense", "status": "posted",
                })
        url = "/api/spending/transactions?period=2026-01&page_size=1&sort_by=amount&sort_direction=asc"
        pages = [(await self.client.get(url + f"&page={n}")).json() for n in (1, 2, 3)]
        self.assertEqual([p["items"][0]["amount"] for p in pages], [-1150, 425, 425])
        self.assertEqual(len({p["items"][0]["id"] for p in pages}), 3)
        for page in pages:
            self.assertEqual((page["total_count"], page["total_pages"], page["filtered_net_cents"]), (3, 3, -300))
        self.assertEqual((await self.client.get(url + "&page=99")).json(), pages[-1])
        queue = (await self.client.get("/api/review?page_size=1&sort_by=amount&sort_direction=asc")).json()
        self.assertEqual(queue["items"][0]["amount"], -1150)
        self.assertEqual(queue["total_count"], len(list(csv.DictReader(
            (await self.client.get("/review.csv")).text.splitlines()))))
        self.assertEqual(before, finance_db.DB.read_bytes())

    async def test_filter_totals_and_options_do_not_depend_on_page(self):
        with finance_db.session(write=True) as db:
            db.execute("INSERT INTO accounts VALUES ('card')")
            db.execute("INSERT INTO accounts VALUES ('cash')")
            db.executemany(
                """INSERT INTO transactions
                (id, account, date, description, amount_cents, status, kind, merchant, category)
                VALUES (?, ?, ?, ?, ?, 'posted', ?, ?, ?)""", [
                    ('a', 'card', '2026-01-04', 'CAFE #334', 425, 'expense', 'Café', 'Dining'),
                    ('b', 'card', '2026-01-04', 'CAFE #334', -425, 'refund', 'Café', 'Dining'),
                    ('c', 'card', '2026-01-04', 'Market %', 300, 'expense', 'Shop', 'Dining'),
                    ('d', 'card', '2026-01-05', 'Market', 1000, 'expense', 'Shop', 'Groceries'),
                    ('e', 'cash', '2026-01-05', 'food', 250, 'expense', 'Cafe 2', 'Dining'),
                ])
        base = "/api/spending/"
        params = dict(period="2026-01", category="Dining", merchant="Shop")
        info = (await self.client.get(base + "summary", params=params)).json()
        self.assertEqual(info["daily"], {"2026-01-04": 300, "2026-01-05": 1250})
        self.assertEqual(info["largest"]["id"], "d")
        self.assertEqual(info["categories"], {"Dining": 300, "Groceries": 1000})
        self.assertEqual(info["merchants"], {"Café": 0, "Shop": 300, "Cafe 2": 250})
        self.assertEqual(info["day_matches"]["2026-01-05"], dict(category=True, merchant=True, both=False))
        self.assertTrue(info["day_matches"]["2026-01-04"]["both"])
        params.update(account="card", day="2026-01-04", merchant="Café")
        for term in [" #334 ", "CAFÉ"]:
            query = dict(params, search=term, page_size=1)
            page = (await self.client.get(base + "transactions", params=query)).json()
            self.assertEqual((page["total_count"], page["filtered_net_cents"]), (2, 0))
            self.assertEqual(len(page["items"]), 1)
        for field, value in [("account", "cash"), ("merchant", "Cafe 2"), ("day", "2026-01-05"),
                             ("search", "%"), ("category", "Groceries")]:
            result = (await self.client.get(base + "transactions", params={**params, field: value})).json()
            self.assertEqual((result["items"], result["total_count"], result["filtered_net_cents"]), ([], 0, 0))
        params.update(account="card", merchant="", search="%", day="")
        narrowed = (await self.client.get(base + "summary", params=params)).json()
        self.assertEqual(narrowed["merchants"], {"Shop": 300})
        self.assertEqual(narrowed["transaction_count"], 5)
        self.assertEqual(narrowed["accounts"], ["card", "cash"])

    async def test_table_inputs_and_empty_pages(self):
        for url in ["/api/spending/transactions?period=2026-02&", "/api/review?"]:
            for bad in ["page=0", "page_size=101", "sort_direction=invalid", "sort_by=unknown"]:
                self.assertEqual((await self.client.get(url + bad)).status_code, 422, bad)
            empty = (await self.client.get(url + "page=8")).json()
            self.assertEqual((empty["items"], empty["page"], empty["total_pages"]), ([], 1, 0))
        summary = (await self.client.get("/api/spending/summary?period=2026-02")).json()
        self.assertIsNone(summary["largest"])
        self.assertEqual(summary["daily"], {})

    async def test_spending_validates_period_and_handles_empty_month(self):
        for suffix in ("", "?period=2026-00", "?period=2026-13", "?period=2026-2", "?period=2026-01-01"):
            response = await self.client.get("/api/spending" + suffix)
            self.assertEqual(response.status_code, 422, suffix)
        empty = await self.client.get("/api/spending?period=2024-02")
        self.assertEqual(empty.json(), {"period": "2024-02", "transactions": []})

    async def test_empty_dashboard_and_retired_snapshot(self):
        response = await self.client.get("/api/dashboard")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["net"], 0)
        self.assertNotIn("review", response.json())
        self.assertEqual((await self.client.get("/api/review")).json()["items"], [])
        self.assertEqual((await self.client.get("/snapshot.html")).status_code, 404)
        self.assertEqual((await self.client.get("/review.csv")).text.count("\n"), 1)

    async def test_generated_schema_and_local_docs(self):
        schema = (await self.client.get("/openapi.json")).json()
        self.assertEqual(schema["info"]["title"], "FiscalFreak")
        self.assertEqual(schema["paths"]["/api/spending"]["get"]["operationId"], "getSpending")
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

    async def test_new_bill_indices_follow_saved_rows_and_remain_editable(self):
        with finance_db.session(write=True) as db:
            db.executemany("INSERT INTO bills (id, position, name) VALUES (?, ?, ?)",
                           ((str(i), i, f"Utility {i}") for i in range(12)))
            db.execute("INSERT INTO bill_months (month, bill_id, amount_cents, remaining_cents, due) "
                       "VALUES ('2027-03', '11', 120, 20, '2027-03-16')")
        update = {"month": "2027-03", "revision": 0, "plan": {"remaining-11": 0}}
        self.assertEqual((await self.client.put("/api/monthly", json=update)).status_code, 200)
        data = (await self.client.get("/api/monthly")).json()
        self.assertEqual(data["snapshot"]["names"][-1], "Utility 11")
        self.assertEqual(data["snapshot"]["billMonths"]["2027-03"]["11"]["remaining"], 20)
        self.assertEqual(data["plans"]["2027-03"]["plan"], {"remaining-11": 0})
        update.update(revision=1, plan={"remaining-12": 1})
        self.assertEqual((await self.client.put("/api/monthly", json=update)).status_code, 400)
        self.assertEqual((await self.client.get("/api/monthly")).json(), data)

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
