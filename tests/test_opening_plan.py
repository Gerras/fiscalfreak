"""The saved dashboard must agree with setup without replacing existing edits."""
import unittest

from sqlalchemy import create_engine, insert

import analyze
import finance_db
from database.models import Savings, savings_entries
from plan_records import sync_opening_savings


class OpeningPlan(unittest.TestCase):
    def test_recurring_dashboard_rounds_each_active_service_like_review(self):
        services = [
            dict(name=name, amount=amount, frequency=frequency, status="active")
            for name, amount, frequency in [
                ("License", 12.06, "annual"), ("Credit", -1.20, "annual"),
                ("Delivery", 3.02, "quarterly"), ("Delivery 2", 3.02, "quarterly"),
            ]
        ]
        result, _ = analyze.summary([], {}, finance_db.ReportOptions(), services)
        forecast = result["forecast"]
        self.assertEqual(forecast["annual_monthly_equivalent"], 91)
        self.assertEqual(forecast["quarterly_monthly_equivalent"], 202)
        self.assertEqual(forecast["monthly_equivalent"], 293)

    def test_opening_savings_ignore_spending_and_unknown_balances_and_preserve_edits(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        with engine.begin() as conn:
            Savings.__table__.create(conn)
            savings_entries.create(conn)
            conn.execute(insert(Savings).values(id=1, revision=0))
            db = conn.connection.driver_connection
            accounts = [
                dict(id="bank", name="Everyday", kind="chequing"),
                dict(id="buffer", name="Buffer", kind="savings"),
                dict(id="extra", name="Goals", kind="savings"),
            ]
            balances = [dict(account_id="bank", amount_cents=20000)]
            sync_opening_savings(conn, accounts, balances)
            self.assertEqual(finance_db.read_savings(db), finance_db.empty_savings())
            balances.append(dict(account_id="buffer", amount_cents=0))
            sync_opening_savings(conn, accounts, balances)
            balances[1]["amount_cents"] = 345
            sync_opening_savings(conn, accounts, balances)
            self.assertEqual(finance_db.read_savings(db), dict(
                revision=1, plan={"accounts": [dict(name="Buffer", amount=0)], "allocations": []},
            ))
