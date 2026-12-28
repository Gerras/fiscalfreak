import datetime as dt
import unittest
from unittest.mock import patch

import monthly
from monthly import SHEET_LABELS, import_sheet, statement_balance
from serve_dashboard import validate_plan
from settings import EXAMPLE_PATH, load_household


class MonthlyTests(unittest.TestCase):
    def test_sheet_current_and_history_are_distinct(self):
        rows = [["", "current", "", 46357]]
        rows.extend([name, "", "", 100] for name in SHEET_LABELS)
        rows[8][1] = 30
        rows[9][1] = 20
        rows[10] = [SHEET_LABELS[9], 1000, "total", 800]
        rows[11] = [SHEET_LABELS[10], 400]
        rows.extend([["left", 550], ["midmonth", 600]])
        snapshot = import_sheet(rows, dt.date(2026, 12, 27))
        self.assertEqual(snapshot["remaining"], [None] * 7 + [3000, 2000])
        self.assertEqual(snapshot["history"]["2026-12"][-1], 80000)
        rows[12][1] = 600
        with self.assertRaises(ValueError):
            import_sheet(rows, dt.date(2026, 12, 27))

    def test_card_balance_requires_due_date_and_full_balance(self):
        profile = load_household(EXAMPLE_PATH)
        self.enterContext(patch.object(monthly, "PROFILE", profile))
        self.enterContext(patch.object(monthly, "BILLS", [bill["name"] for bill in profile["monthly"]["bills"]]))
        prefix = "Scotia Momentum Visa Infinite XXXX 1234 Payment Due Date Jan 15, 2027 "
        self.assertIsNone(statement_balance(prefix + "Minimum Payment $10.00"))
        self.assertIsNone(statement_balance(prefix + "New Balance $200.00 CR"))
        result = statement_balance(prefix + "Total Minimum Payment $10.00 New Balance = $1,230.42")
        self.assertEqual(result, dict(card="Card A", due="2027-01-15", amount=123042))

    def test_local_overrides(self):
        validate_plan({"cash": -125, "remaining-1": 0, "midmonth-0": True})
        for invalid in ({"cash": True}, {"amount-3": -1}, {"remaining-9": 1}, {"carry-1": 1}):
            with self.assertRaises(ValueError):
                validate_plan(invalid)
