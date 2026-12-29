"""Check local plans and historical evidence against disposable household data."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import finance_db
from database import migrations
from monthly import planner_inputs, planner_snapshot, statement_balance
from serve_dashboard import validate_plan
from settings import EXAMPLE_PATH, load_household


class MonthlyTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.connection = self.enterContext(finance_db.engine_for(self.root / "test.db", "rwc").begin())
        migrations.upgrade(self.connection)
        self.db = self.connection.connection.driver_connection

    def test_legacy_profiles_preserve_custom_mappings_and_ignore_retired_fields(self):
        profile = load_household(EXAMPLE_PATH)
        profile["googleSheets"] = {"documentId": "unused", "monthlyTabId": "unused"}
        profile["monthly"].update(cashLabel="cash", reserveLabel="reserve")
        for bill in profile["monthly"]["bills"]:
            bill["sheetLabel"] = "unused"
        path = self.root / "profile.json"
        path.write_text(json.dumps(profile))
        self.assertEqual(load_household(path), load_household(EXAMPLE_PATH))
        profile["monthly"]["bills"] = profile["monthly"]["bills"][:1]
        profile["accounts"] = profile["accounts"][:1]
        path.write_text(json.dumps(profile))
        self.assertEqual(load_household(path)["accounts"], profile["accounts"])
        profile["monthly"]["bills"] = []
        profile["accounts"] = []
        path.write_text(json.dumps(profile))
        self.assertEqual(load_household(path)["monthly"]["bills"], [])

    def test_empty_and_local_plans_ignore_example_bills(self):
        with patch("settings.load_household", side_effect=AssertionError):
            self.assertEqual(planner_snapshot(self.connection)["names"], [])
            self.db.executescript("""
                INSERT INTO household (id, state, first_month, reserve_cents)
                    VALUES (1, 'established', '2027-03', 50000);
                INSERT INTO monthly_plans VALUES ('2027-03', 0);
                INSERT INTO accounts VALUES ('wallet'), ('bank'), ('savings');
                INSERT INTO plan_accounts (id, spending) VALUES ('wallet', 1), ('bank', 1), ('savings', 0);
                INSERT INTO account_balances VALUES
                    ('wallet', '2027-03-09', 'opening', 1000),
                    ('bank', '2027-03-10', 'opening', 299000),
                    ('savings', '2027-03-10', 'opening', 120000);
                INSERT INTO contributions (id, name, source_id, due, amount_cents, remaining_cents)
                    VALUES ('transfer', 'Savings', 'bank', '2027-03-20', 20000, 15000);
            """)
            snapshot = planner_snapshot(self.connection)
            self.assertEqual(snapshot["names"], [])
            self.assertEqual(snapshot["firstMonth"], "2027-03")
            self.assertEqual(snapshot["reserve"], 50000)
            self.assertEqual(snapshot["balances"], {"2027-03-10": 300000})
            self.assertEqual(snapshot["contributions"]["2027-03"][0]["remaining"], 15000)
            self.assertEqual(finance_db.read_plans(self.db), {"2027-03": {"revision": 0, "plan": {}}})

    def test_imported_slots_and_overrides_keep_their_original_indices(self):
        self.db.executescript("""
            INSERT INTO bills (id, position, legacy_index, name, midmonth, included, carry)
                VALUES ('a', 1, 0, 'First', 1, 1, 0), ('b', 0, 1, 'Second', 0, 1, 1);
            INSERT INTO monthly_payments VALUES (1, '2027-01', 'Confirmed');
        """)
        snapshot = dict(asOf="2027-02-10", cash=25000, reserve=0, remaining=[None, 0],
                        history={"2027-01": [320, None, 320], "2027-02": [500, 0, 490]})
        finance_db.write_monthly(self.db, snapshot)
        finance_db.write_plan(self.db, "2027-01", 2, {"remaining-0": 100})
        result = planner_snapshot(self.connection)
        self.assertEqual(result["names"], ["Second", "First"])
        self.assertEqual([row["index"] for row in result["billDefaults"]], [1, 0])
        self.assertEqual(result["paidThrough"], "2027-01")
        self.assertEqual(result["history"], snapshot["history"])
        self.assertEqual(result["remaining"], snapshot["remaining"])
        self.assertEqual(finance_db.read_plans(self.db)["2027-01"]["plan"], {"remaining-0": 100})

    def test_card_balance_requires_due_date_and_full_balance(self):
        accounts = [dict(provider="scotia-visa", last_four="1234", card="Shared")]
        prefix = "Scotia Momentum Visa Infinite XXXX 1234 Payment Due Date Jan 15, 2027 "
        self.assertIsNone(statement_balance(prefix + "Minimum Payment $10.00", accounts))
        self.assertIsNone(statement_balance(prefix + "New Balance $200.00 CR", accounts))
        result = statement_balance(prefix + "Total Minimum Payment $10.00 New Balance = $1,230.42", accounts)
        self.assertEqual(result, dict(card="Shared", due="2027-01-15", amount=123042))

    def test_imports_use_saved_account_mapping_and_keep_archived_evidence(self):
        self.db.executescript("""
            INSERT INTO accounts VALUES ('bank'), ('card');
            INSERT INTO plan_accounts (id, provider, last_four)
                VALUES ('bank', 'scotia-bank', '2468'), ('card', 'bmo', '4567');
            INSERT INTO bills (id, position, name) VALUES ('card-bill', 0, 'Joint card');
            INSERT INTO statement_cards VALUES ('card', 'card-bill');
            INSERT INTO statements VALUES ('old.pdf', 'Joint card', '2027-01-15', 2000);
            INSERT INTO balances VALUES ('2027-01-03', 1000);
        """)
        bank = self.root / "new-accounts"
        bank.mkdir()
        (bank / "Ultimate_Package_2468_test.csv").write_text("Date,Balance\n2027-02-10,20.00\n")
        statements = self.root / "statements"
        statements.mkdir()
        (statements / "test.pdf").touch()
        with patch("pypdf.PdfReader") as pdf:
            pdf.return_value.pages[0].extract_text.return_value = (
                "BMO Mastercard XXXX 4567 Payment Due Date Feb 15, 2027 New Balance $30.00"
            )
            snapshot = planner_inputs(self.root, self.connection, refresh=True)
        self.assertEqual(snapshot["balances"], {"2027-01-03": 1000, "2027-02-10": 2000})
        self.assertEqual(snapshot["statements"], [
            dict(card="Joint card", due="2027-01-15", amount=2000),
            dict(card="Joint card", due="2027-02-15", amount=3000),
        ])

    def test_local_overrides(self):
        validate_plan({"cash": -125, "remaining-11": 0, "midmonth-0": True}, bill_indices={0, 11})
        for invalid in ({"cash": True}, {"amount-3": -1}, {"remaining-9": 1}, {"carry-1": 1},
                        {"remaining-01": 2}, {"include--1": True}):
            with self.assertRaises(ValueError):
                validate_plan(invalid, bill_indices={0, 1, 3})
