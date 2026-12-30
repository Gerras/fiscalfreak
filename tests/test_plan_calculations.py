"""Synthetic household plans, independent of profiles and databases."""
from types import MappingProxyType

import pytest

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


def test_read_only_record_mappings():
    plan = maple_house()
    for key, rows in plan.items():
        if isinstance(rows, list):
            plan[key] = [MappingProxyType(row) for row in rows]
    assert calculate_plan(**plan)["forecast_cents"] == 320000


def test_partial_rent_and_completed_savings():
    plan = household()
    plan["bill_months"][0]["remaining_cents"] = 100000
    plan["bill_months"][1].update(awaiting_statement=False, amount_cents=30000,
                                  remaining_cents=30000, due="2027-03-17")
    plan["contributions"][0].update(amount_cents=48000, remaining_cents=0)
    review = calculate_plan(**plan)
    assert review["income_cents"] == 500000
    assert review["costs_cents"] == 152000
    assert review["planned_savings_cents"] == 48000
    assert review["forecast_cents"] == 300000
    assert review["known_remaining_bills_cents"] == 130000
    assert review["remaining_savings_cents"] == 0
    assert review["available_cents"] == 120000


def test_maple_house_awaits_statement_then_has_420_available():
    plan = maple_house()
    review = calculate_plan(**plan)
    assert review["income"][0]["pay_dates"] == ["2027-03-15", "2027-03-31"]
    assert review["costs_cents"] == 160000
    assert review["forecast_cents"] == 320000
    assert review["balance_cents"] == 300000
    assert review["known_bills_cents"] == 158000
    assert review["awaiting_statements"] == ["card"]
    assert review["available_cents"] is None
    assert review["accounts"]["cash"]["shortfall_cents"] is None

    plan["bill_months"][1].update(awaiting_statement=False, amount_cents=30000,
                                  remaining_cents=30000, due="2027-03-17")
    review = calculate_plan(**plan)
    assert review["available_cents"] == 42000
    assert review["forecast_cents"] == 320000
    assert [item["due"] for item in review["obligations"]] == [
        "2027-03-12", "2027-03-17", "2027-03-18", "2027-03-20",
    ]


def test_shared_statement_and_explicit_zero():
    plan = household()
    plan["accounts"].append(dict(id="second", spending=False))
    plan["statement_cards"].append(dict(account_id="second", bill_id="card"))
    plan["bill_months"][1].update(awaiting_statement=False, amount_cents=0,
                                  remaining_cents=0, due="2027-03-17")
    review = calculate_plan(**plan)
    assert review["available_cents"] == 80000
    assert review["awaiting_statements"] == []
    plan["bill_months"][1].update(amount_cents=30000, remaining_cents=30000)
    review = calculate_plan(**plan)
    assert review["available_cents"] == 50000
    assert review["costs_cents"] == 152000
    assert review["known_bills_cents"] == 180000


def test_funding_shortfall_despite_household_surplus():
    plan = empty_plan()
    plan["accounts"][0]["last_four"] = "1234"
    plan["accounts"].append(dict(id="other", spending=True, last_four="1234"))
    plan["balances"].append(dict(account_id="other", as_of="2027-03-01", amount_cents=50000))
    plan["bills"].append(dict(id="rent", funding_id="cash"))
    plan["bill_months"].append(dict(month="2027-03", bill_id="rent", due="2027-03-12",
                                    amount_cents=12000, remaining_cents=12000))
    review = calculate_plan(**plan)
    assert review["available_cents"] == 38000
    assert review["accounts"]["cash"]["shortfall_cents"] == 12000
    assert review["accounts"]["other"]["available_cents"] == 50000
    plan["balances"][0]["verified"] = False
    review = calculate_plan(**plan)
    assert review["available_cents"] is None
    assert review["accounts"]["cash"]["shortfall_cents"] is None
    assert review["accounts"]["other"]["available_cents"] == 50000


def test_missing_balance_and_unknown_statement_are_scoped():
    plan = household()
    plan["accounts"].append(dict(id="other", spending=True))
    plan["balances"].append(dict(account_id="other", as_of="2027-03-10", amount_cents=123))
    review = calculate_plan(**plan)
    assert review["accounts"]["other"]["available_cents"] == 123
    assert review["available_cents"] is None
    plan["balances"].clear()
    review = calculate_plan(**plan)
    assert review["balance_cents"] is None
    assert review["accounts"]["other"]["available_cents"] is None


def test_cash_only_zero_and_negative_balance():
    plan = empty_plan()
    review = calculate_plan(**plan)
    assert review["forecast_cents"] == 0
    assert review["available_cents"] == 0
    plan["balances"][0]["amount_cents"] = -100
    plan["reserve_cents"] = 25
    review = calculate_plan(**plan)
    assert review["shortfall_cents"] == 125
    assert review["accounts"]["cash"]["shortfall_cents"] == 100


def test_monthly_exception_is_applied_to_linked_service_once():
    plan = maple_house()
    plan["bill_months"][2].update(amount_cents=9500, remaining_cents=6000, due="2027-03-19")
    review = calculate_plan(**plan)
    assert review["costs_cents"] == 161500
    assert review["known_remaining_bills_cents"] == 156000
    assert review["obligations"][1]["due"] == "2027-03-19"
    assert plan["commitments"][1]["amount_cents"] == 8000


@pytest.mark.parametrize("amount, frequency, expected", [
    pytest.param(1205, "annual", 100, id="annual-round-down"),
    pytest.param(1206, "annual", 101, id="annual-half-cent"),
    pytest.param(302, "quarterly", 101, id="quarterly-round-up"),
])
def test_monthly_equivalent_rounds_to_nearest_cent(amount, frequency, expected):
    assert monthly_equivalent(amount, frequency) == expected


def test_estimated_annual_cost_is_included_in_forecast():
    plan = household()
    plan["commitments"][0].update(amount_cents=1206, frequency="annual", estimated=True)
    review = calculate_plan(**plan)
    assert review["costs_cents"] == 150101
    assert review["costs"][1]["estimated"]


def test_annual_cost_without_an_occurrence_and_with_a_zero_override():
    plan = maple_house()
    plan["commitments"][1].update(frequency="annual", amount_cents=12000)
    annual = plan["bill_months"].pop()
    review = calculate_plan(**plan)
    assert review["costs_cents"] == 153000
    assert review["known_remaining_bills_cents"] == 150000
    assert len(review["obligations"]) == 3
    plan["bill_months"].append(dict(annual, amount_cents=0, remaining_cents=0))
    review = calculate_plan(**plan)
    assert review["costs_cents"] == 152000
    assert review["obligations"][1]["due"] == "2027-03-18"


def test_database_flags_and_optional_nulls():
    plan = maple_house()
    plan["accounts"][0]["spending"] = 1
    plan["accounts"][1]["spending"] = 0
    plan["commitments"][0]["estimated"] = 1
    plan["commitments"][1]["estimated"] = None
    plan["bill_months"][0]["awaiting_statement"] = None
    plan["bill_months"][1]["awaiting_statement"] = 1
    review = calculate_plan(**plan)
    assert review["costs"][1]["estimated"]
    assert not review["costs"][2]["estimated"]
    assert review["awaiting_statements"] == ["card"]


def test_multiple_income_sources_include_irregular_estimate():
    plan = empty_plan()
    plan["income"] = [
        dict(id="salary", destination_id="cash", frequency="biweekly", payday="2027-02-01",
             amount_cents=150000),
        dict(id="hourly", destination_id="cash", frequency="weekly", payday="2027-04-05",
             amount_cents=50000),
        dict(id="tips", destination_id="cash", frequency="irregular", amount_cents=12345),
    ]
    review = calculate_plan(**plan)
    assert review["income"][0]["pay_dates"] == ["2027-03-01", "2027-03-15", "2027-03-29"]
    assert review["income"][1]["pay_dates"] == [
        "2027-03-01", "2027-03-08", "2027-03-15", "2027-03-22", "2027-03-29",
    ]
    assert review["income"][2]["estimated"]
    assert review["forecast_cents"] == 712345
    assert review["available_cents"] == 0


def test_bill_due_date_clips_without_changing_the_schedule():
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
    assert review["obligations"][2]["due"] == "2028-02-29"
    assert plan["commitments"][1]["due_day"] == 31


@pytest.mark.parametrize("month, schedule, expected", [
    pytest.param("2027-02", dict(frequency="monthly", day=31), ["2027-02-28"],
                 id="february"),
    pytest.param("2028-02", dict(frequency="monthly", day=31), ["2028-02-29"],
                 id="leap-year"),
    pytest.param("2027-04", dict(frequency="monthly", day=31), ["2027-04-30"],
                 id="thirty-day-month"),
    pytest.param("2027-02", dict(frequency="twice-monthly", day=30, second_day=31),
                 ["2027-02-28", "2027-02-28"], id="two-deposits-on-last-day"),
    pytest.param("2028-01", dict(frequency="weekly", payday="2027-12-25"),
                 ["2028-01-01", "2028-01-08", "2028-01-15", "2028-01-22", "2028-01-29"],
                 id="weekly-across-new-year"),
])
def test_pay_dates_at_month_and_year_boundaries(month, schedule, expected):
    assert pay_dates(month, schedule) == expected


@pytest.mark.parametrize("reserve", [
    pytest.param(None, id="missing"),
    pytest.param(-1, id="negative"),
    pytest.param(True, id="boolean"),
    pytest.param(1.0, id="float"),
    pytest.param("1", id="string"),
    pytest.param(10**12 + 1, id="above-limit"),
])
def test_invalid_reserve_is_rejected(reserve):
    plan = empty_plan()
    plan["reserve_cents"] = reserve
    with pytest.raises(ValueError, match="Invalid reserve"):
        calculate_plan(**plan)


@pytest.mark.parametrize("due", [
    pytest.param("2027-02-29", id="non-leap-year"),
    pytest.param("2027-03-32", id="day-out-of-range"),
    pytest.param("2027-3-01", id="unpadded-month"),
    pytest.param("2027-04-01", id="outside-plan-month"),
    pytest.param(None, id="missing"),
])
def test_invalid_contribution_due_date_is_rejected(due):
    plan = household()
    plan["contributions"][0]["due"] = due
    with pytest.raises(ValueError, match="Contribution|contribution"):
        calculate_plan(**plan)


@pytest.mark.parametrize("schedule", [
    pytest.param(dict(frequency="biweekly"), id="missing-payday"),
    pytest.param(dict(frequency="monthly", day=0), id="day-zero"),
    pytest.param(dict(frequency="twice-monthly", day=15, second_day=15), id="same-day-twice"),
    pytest.param(dict(frequency="weekly", payday="2027-02-29"), id="impossible-payday"),
    pytest.param(dict(frequency="irregular", payday="2027-02-28"), id="outside-plan-month"),
])
def test_invalid_income_schedule_is_rejected(schedule):
    with pytest.raises(ValueError):
        pay_dates("2027-03", schedule)


@pytest.mark.parametrize("collection, index, changes", [
    pytest.param("accounts", 0, dict(spending=2), id="invalid-spending-flag"),
    pytest.param("accounts", 0, dict(spending=None), id="missing-spending-flag"),
    pytest.param("accounts", 1, dict(closing_day=32), id="invalid-closing-day"),
    pytest.param("income", 0, dict(destination_id="missing"), id="unknown-income-account"),
    pytest.param("income", 0, dict(destination_id="visa"), id="income-to-card"),
    pytest.param("income", 0, dict(destination_id=[]), id="list-as-income-account"),
    pytest.param("income", 0, dict(amount_cents=None), id="missing-income-amount"),
    pytest.param("bills", 0, dict(funding_id="visa"), id="bill-funded-by-card"),
    pytest.param("bill_months", 0, dict(remaining_cents=150001), id="remaining-above-bill"),
    pytest.param("bill_months", 0, dict(month="2027-04"), id="wrong-bill-month"),
    pytest.param("bill_months", 0, dict(due="2027-03-32"), id="invalid-bill-date"),
    pytest.param("bill_months", 0, dict(awaiting_statement=True), id="rent-awaiting-statement"),
    pytest.param("bill_months", 1, dict(awaiting_statement=False), id="missing-statement-amount"),
    pytest.param("bill_months", 1, dict(awaiting_statement=2), id="invalid-statement-flag"),
    pytest.param("bill_months", 1, dict(amount_cents=0), id="amount-while-awaiting-statement"),
    pytest.param("contributions", 0, dict(source_id="savings"), id="same-source-and-destination"),
    pytest.param("contributions", 0, dict(remaining_cents=-1), id="negative-remaining-savings"),
    pytest.param("services", 1, dict(payment_id="visa"), id="mismatched-service-account"),
    pytest.param("statement_cards", 0, dict(bill_id="missing"), id="unknown-statement-bill"),
    pytest.param("commitments", 0, dict(frequency="unknown"), id="unknown-cost-frequency"),
    pytest.param("commitments", 0, dict(estimated=1.0), id="float-estimate-flag"),
    pytest.param("commitments", 1, dict(amount_cents=None), id="missing-commitment-amount"),
])
def test_invalid_links_and_inconsistent_obligations_are_rejected(collection, index, changes):
    plan = maple_house()
    plan[collection][index].update(changes)
    with pytest.raises(ValueError):
        calculate_plan(**plan)


@pytest.mark.parametrize("bill_id", ["rent", "card", "broadband"])
def test_missing_monthly_bill_or_statement_is_rejected(bill_id):
    plan = maple_house()
    plan["bill_months"] = [row for row in plan["bill_months"] if row["bill_id"] != bill_id]
    with pytest.raises(ValueError, match="Missing monthly bill record"):
        calculate_plan(**plan)


@pytest.mark.parametrize("collection", [
    "accounts", "income", "commitments", "bills", "bill_months",
    "services", "statement_cards", "contributions", "balances",
])
def test_duplicate_records_are_rejected(collection):
    plan = maple_house()
    plan[collection].append(plan[collection][0].copy())
    with pytest.raises(ValueError, match="duplicate"):
        calculate_plan(**plan)


@pytest.mark.parametrize("collection", ["bills", "services"])
def test_duplicate_commitment_links_are_rejected(collection):
    plan = maple_house()
    plan[collection][0]["commitment_id"] = "network"
    with pytest.raises(ValueError, match="duplicate"):
        calculate_plan(**plan)
