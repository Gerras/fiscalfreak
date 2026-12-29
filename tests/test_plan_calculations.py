"""Synthetic household plans, independent of profiles and databases."""
import unittest
from types import MappingProxyType

from plan_calculations import calculate_plan, monthly_equivalent, pay_dates


def empty_plan():
    return dict(
        month="2027-03", reserve_cents=0,
        accounts=[dict(id="cash", spending=True)],
        balances=[dict(account_id="cash", as_of="2027-03-10", amount_cents=0)],
        income=[], commitments=[], bills=[], bill_months=[], services=[],
        statement_cards=[], contributions=[],
    )


def household():
    plan = empty_plan()
    plan["reserve_cents"] = 50000
    plan["accounts"].extend([dict(id="visa", spending=False), dict(id="savings", spending=False)])
    plan["balances"][0]["amount_cents"] = 300000
    plan["balances"].append(dict(account_id="savings", as_of="2027-03-10", amount_cents=120000))
    plan["income"].append(dict(id="pay", destination_id="cash", amount_cents=250000,
                               frequency="twice-monthly", day=15, second_day=31))
    plan["bills"].extend([dict(id="rent", funding_id="cash"), dict(id="card", funding_id="cash")])
    plan["bill_months"].extend([
        dict(month="2027-03", bill_id="rent", due="2027-03-12", amount_cents=150000,
             remaining_cents=150000),
        dict(month="2027-03", bill_id="card", awaiting_statement=True),
    ])
    plan["statement_cards"].append(dict(account_id="visa", bill_id="card"))
    plan["commitments"].append(dict(id="tv", amount_cents=2000, frequency="monthly"))
    plan["services"].append(dict(id="streaming", commitment_id="tv", payment_id="visa"))
    plan["contributions"].append(dict(id="save", source_id="cash", destination_id="savings",
                                      due="2027-03-20", amount_cents=20000, remaining_cents=20000))
    return plan


def maple_house():
    plan = household()
    plan["commitments"].append(dict(id="network", amount_cents=8000, frequency="monthly", due_day=18))
    plan["services"].append(dict(id="internet", commitment_id="network", payment_id="cash"))
    plan["bills"].append(dict(id="broadband", funding_id="cash", commitment_id="network"))
    plan["bill_months"].append(dict(month="2027-03", bill_id="broadband", remaining_cents=8000))
    return plan


class PlanningTests(unittest.TestCase):
    def test_read_only_record_mappings(self):
        plan = maple_house()
        for key, rows in plan.items():
            if isinstance(rows, list):
                plan[key] = [MappingProxyType(row) for row in rows]
        self.assertEqual(calculate_plan(**plan)["forecast_cents"], 320000)

    def test_partial_rent_and_completed_savings(self):
        plan = household()
        plan["bill_months"][0]["remaining_cents"] = 100000
        plan["bill_months"][1].update(awaiting_statement=False, amount_cents=30000,
                                      remaining_cents=30000, due="2027-03-17")
        plan["contributions"][0].update(amount_cents=48000, remaining_cents=0)
        review = calculate_plan(**plan)
        self.assertEqual(review["income_cents"], 500000)
        self.assertEqual(review["costs_cents"], 152000)
        self.assertEqual(review["planned_savings_cents"], 48000)
        self.assertEqual(review["forecast_cents"], 300000)
        self.assertEqual(review["known_remaining_bills_cents"], 130000)
        self.assertEqual(review["remaining_savings_cents"], 0)
        self.assertEqual(review["available_cents"], 120000)

    def test_maple_house_awaits_statement_then_has_420_available(self):
        plan = maple_house()
        review = calculate_plan(**plan)
        self.assertEqual(review["income"][0]["pay_dates"], ["2027-03-15", "2027-03-31"])
        self.assertEqual(review["costs_cents"], 160000)
        self.assertEqual(review["forecast_cents"], 320000)
        self.assertEqual(review["balance_cents"], 300000)
        self.assertEqual(review["known_bills_cents"], 158000)
        self.assertEqual(review["awaiting_statements"], ["card"])
        self.assertIsNone(review["available_cents"])
        self.assertIsNone(review["accounts"]["cash"]["shortfall_cents"])

        plan["bill_months"][1].update(awaiting_statement=False, amount_cents=30000,
                                      remaining_cents=30000, due="2027-03-17")
        review = calculate_plan(**plan)
        self.assertEqual(review["available_cents"], 42000)
        self.assertEqual(review["forecast_cents"], 320000)
        self.assertEqual([item["due"] for item in review["obligations"]],
                         ["2027-03-12", "2027-03-17", "2027-03-18", "2027-03-20"])

    def test_shared_statement_and_explicit_zero(self):
        plan = household()
        plan["accounts"].append(dict(id="second", spending=False))
        plan["statement_cards"].append(dict(account_id="second", bill_id="card"))
        plan["bill_months"][1].update(awaiting_statement=False, amount_cents=0,
                                      remaining_cents=0, due="2027-03-17")
        review = calculate_plan(**plan)
        self.assertEqual(review["available_cents"], 80000)
        self.assertEqual(review["awaiting_statements"], [])
        plan["bill_months"][1].update(amount_cents=30000, remaining_cents=30000)
        review = calculate_plan(**plan)
        self.assertEqual(review["available_cents"], 50000)
        self.assertEqual(review["costs_cents"], 152000)
        self.assertEqual(review["known_bills_cents"], 180000)

    def test_funding_shortfall_despite_household_surplus(self):
        plan = empty_plan()
        plan["accounts"][0]["last_four"] = "1234"
        plan["accounts"].append(dict(id="other", spending=True, last_four="1234"))
        plan["balances"].append(dict(account_id="other", as_of="2027-03-01", amount_cents=50000))
        plan["bills"].append(dict(id="rent", funding_id="cash"))
        plan["bill_months"].append(dict(month="2027-03", bill_id="rent", due="2027-03-12",
                                        amount_cents=12000, remaining_cents=12000))
        review = calculate_plan(**plan)
        self.assertEqual(review["available_cents"], 38000)
        self.assertEqual(review["accounts"]["cash"]["shortfall_cents"], 12000)
        self.assertEqual(review["accounts"]["other"]["available_cents"], 50000)
        plan["balances"][0]["verified"] = False
        review = calculate_plan(**plan)
        self.assertIsNone(review["available_cents"])
        self.assertIsNone(review["accounts"]["cash"]["shortfall_cents"])
        self.assertEqual(review["accounts"]["other"]["available_cents"], 50000)

    def test_missing_balance_and_unknown_statement_are_scoped(self):
        plan = household()
        plan["accounts"].append(dict(id="other", spending=True))
        plan["balances"].append(dict(account_id="other", as_of="2027-03-10", amount_cents=123))
        review = calculate_plan(**plan)
        self.assertEqual(review["accounts"]["other"]["available_cents"], 123)
        self.assertIsNone(review["available_cents"])
        plan["balances"].clear()
        review = calculate_plan(**plan)
        self.assertIsNone(review["balance_cents"])
        self.assertIsNone(review["accounts"]["other"]["available_cents"])

    def test_cash_only_zero_and_negative_balance(self):
        plan = empty_plan()
        review = calculate_plan(**plan)
        self.assertEqual(review["forecast_cents"], 0)
        self.assertEqual(review["available_cents"], 0)
        plan["balances"][0]["amount_cents"] = -100
        plan["reserve_cents"] = 25
        review = calculate_plan(**plan)
        self.assertEqual(review["shortfall_cents"], 125)
        self.assertEqual(review["accounts"]["cash"]["shortfall_cents"], 100)

    def test_monthly_exception_is_applied_to_linked_service_once(self):
        plan = maple_house()
        plan["bill_months"][2].update(amount_cents=9500, remaining_cents=6000, due="2027-03-19")
        review = calculate_plan(**plan)
        self.assertEqual(review["costs_cents"], 161500)
        self.assertEqual(review["known_remaining_bills_cents"], 156000)
        self.assertEqual(review["obligations"][1]["due"], "2027-03-19")
        self.assertEqual(plan["commitments"][1]["amount_cents"], 8000)

    def test_cost_equivalents_and_estimates(self):
        self.assertEqual(monthly_equivalent(1205, "annual"), 100)
        self.assertEqual(monthly_equivalent(1206, "annual"), 101)
        self.assertEqual(monthly_equivalent(302, "quarterly"), 101)
        plan = household()
        plan["commitments"][0].update(amount_cents=1206, frequency="annual", estimated=True)
        review = calculate_plan(**plan)
        self.assertEqual(review["costs_cents"], 150101)
        self.assertTrue(review["costs"][1]["estimated"])

    def test_annual_cost_without_an_occurrence_and_with_a_zero_override(self):
        plan = maple_house()
        plan["commitments"][1].update(frequency="annual", amount_cents=12000)
        annual = plan["bill_months"].pop()
        review = calculate_plan(**plan)
        self.assertEqual(review["costs_cents"], 153000)
        self.assertEqual(review["known_remaining_bills_cents"], 150000)
        self.assertEqual(len(review["obligations"]), 3)
        plan["bill_months"].append(dict(annual, amount_cents=0, remaining_cents=0))
        review = calculate_plan(**plan)
        self.assertEqual(review["costs_cents"], 152000)
        self.assertEqual(review["obligations"][1]["due"], "2027-03-18")

    def test_database_flags_and_optional_nulls(self):
        plan = maple_house()
        plan["accounts"][0]["spending"] = 1
        plan["accounts"][1]["spending"] = 0
        plan["commitments"][0]["estimated"] = 1
        plan["commitments"][1]["estimated"] = None
        plan["bill_months"][0]["awaiting_statement"] = None
        plan["bill_months"][1]["awaiting_statement"] = 1
        review = calculate_plan(**plan)
        self.assertTrue(review["costs"][1]["estimated"])
        self.assertFalse(review["costs"][2]["estimated"])
        self.assertEqual(review["awaiting_statements"], ["card"])

    def test_income_schedules_and_multiple_sources(self):
        plan = empty_plan()
        plan["income"] = [
            dict(id="salary", destination_id="cash", frequency="biweekly", payday="2027-02-01",
                 amount_cents=150000),
            dict(id="hourly", destination_id="cash", frequency="weekly", payday="2027-04-05",
                 amount_cents=50000),
            dict(id="tips", destination_id="cash", frequency="irregular", amount_cents=12345),
        ]
        review = calculate_plan(**plan)
        self.assertEqual(review["income"][0]["pay_dates"], ["2027-03-01", "2027-03-15", "2027-03-29"])
        self.assertEqual(review["income"][1]["pay_dates"],
                         ["2027-03-01", "2027-03-08", "2027-03-15", "2027-03-22", "2027-03-29"])
        self.assertTrue(review["income"][2]["estimated"])
        self.assertEqual(review["forecast_cents"], 712345)
        self.assertEqual(review["available_cents"], 0)

    def test_bill_due_date_clips_without_changing_the_schedule(self):
        plan = maple_house()
        plan.update(month="2028-02")
        plan["balances"][0]["as_of"] = "2028-02-10"
        plan["balances"][1]["as_of"] = "2028-02-10"
        plan["bill_months"][0].update(month="2028-02", due="2028-02-12")
        plan["bill_months"][1].update(month="2028-02")
        plan["bill_months"][2].update(month="2028-02")
        plan["commitments"][1]["due_day"] = 31
        plan["contributions"][0]["due"] = "2028-02-20"
        review = calculate_plan(**plan)
        self.assertEqual(review["obligations"][2]["due"], "2028-02-29")
        self.assertEqual(plan["commitments"][1]["due_day"], 31)

    def test_short_months_and_year_boundary(self):
        monthly = dict(frequency="monthly", day=31)
        self.assertEqual(pay_dates("2027-02", monthly), ["2027-02-28"])
        self.assertEqual(pay_dates("2028-02", monthly), ["2028-02-29"])
        self.assertEqual(pay_dates("2027-04", monthly), ["2027-04-30"])
        self.assertEqual(pay_dates("2027-02", dict(frequency="twice-monthly", day=30, second_day=31)),
                         ["2027-02-28", "2027-02-28"])
        self.assertEqual(pay_dates("2028-01", dict(frequency="weekly", payday="2027-12-25")),
                         ["2028-01-01", "2028-01-08", "2028-01-15", "2028-01-22", "2028-01-29"])

    def test_invalid_amounts_dates_and_missing_answers(self):
        for invalid in (None, -1, True, 1.0, "1", 10**12 + 1):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                calculate_plan(**dict(empty_plan(), reserve_cents=invalid))
        for invalid in ("2027-02-29", "2027-03-32", "2027-3-01", "2027-04-01", None):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                plan = household()
                plan["contributions"][0]["due"] = invalid
                calculate_plan(**plan)
        for schedule in (dict(frequency="biweekly"), dict(frequency="monthly", day=0),
                         dict(frequency="twice-monthly", day=15, second_day=15),
                         dict(frequency="weekly", payday="2027-02-29"),
                         dict(frequency="irregular", payday="2027-02-28")):
            with self.subTest(schedule=schedule), self.assertRaises(ValueError):
                pay_dates("2027-03", schedule)

    def test_invalid_links_and_inconsistent_obligations(self):
        for collection, index, changes in (
            ("accounts", 0, dict(spending=2)),
            ("accounts", 0, dict(spending=None)),
            ("accounts", 1, dict(closing_day=32)),
            ("income", 0, dict(destination_id="missing")),
            ("income", 0, dict(destination_id="visa")),
            ("income", 0, dict(destination_id=[])),
            ("income", 0, dict(amount_cents=None)),
            ("bills", 0, dict(funding_id="visa")),
            ("bill_months", 0, dict(remaining_cents=150001)),
            ("bill_months", 0, dict(month="2027-04")),
            ("bill_months", 0, dict(due="2027-03-32")),
            ("bill_months", 0, dict(awaiting_statement=True)),
            ("bill_months", 1, dict(awaiting_statement=False)),
            ("bill_months", 1, dict(awaiting_statement=2)),
            ("bill_months", 1, dict(amount_cents=0)),
            ("contributions", 0, dict(source_id="savings")),
            ("contributions", 0, dict(remaining_cents=-1)),
            ("services", 1, dict(payment_id="visa")),
            ("statement_cards", 0, dict(bill_id="missing")),
            ("commitments", 0, dict(frequency="unknown")),
            ("commitments", 0, dict(estimated=1.0)),
            ("commitments", 1, dict(amount_cents=None)),
        ):
            with self.subTest(collection=collection, changes=changes), self.assertRaises(ValueError):
                plan = maple_house()
                plan[collection][index].update(changes)
                calculate_plan(**plan)

    def test_missing_monthly_bill_or_statement_is_invalid(self):
        for index in range(3):
            plan = maple_house()
            plan["bill_months"].pop(index)
            with self.subTest(index=index), self.assertRaises(ValueError):
                calculate_plan(**plan)

    def test_duplicate_commitments_and_links_are_rejected(self):
        for collection in ("accounts", "income", "commitments", "bills", "bill_months",
                           "services", "statement_cards", "contributions", "balances"):
            with self.subTest(collection=collection), self.assertRaises(ValueError):
                plan = maple_house()
                plan[collection].append(plan[collection][0].copy())
                calculate_plan(**plan)
        plan = maple_house()
        plan["bills"][0]["commitment_id"] = "network"
        with self.assertRaises(ValueError):
            calculate_plan(**plan)
        plan = maple_house()
        plan["services"][0]["commitment_id"] = "network"
        with self.assertRaises(ValueError):
            calculate_plan(**plan)
