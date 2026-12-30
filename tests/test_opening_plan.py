"""Verify dashboard calculations and persisted opening savings."""
import pytest

import analyze
import finance_db
from plan_records import sync_opening_savings


def test_recurring_dashboard_rounds_each_active_service_like_review():
    services = [
        dict(name=name, amount=amount, frequency=frequency, status="active")
        for name, amount, frequency in [
            ("License", 12.06, "annual"), ("Credit", -1.20, "annual"),
            ("Delivery", 3.02, "quarterly"), ("Delivery 2", 3.02, "quarterly"),
        ]
    ]
    result, _ = analyze.summary([], {}, finance_db.ReportOptions(), services)
    forecast = result["forecast"]
    assert forecast["annual_monthly_equivalent"] == 91
    assert forecast["quarterly_monthly_equivalent"] == 202
    assert forecast["monthly_equivalent"] == 293


@pytest.fixture
def accounts():
    return [
        dict(id="bank", name="Everyday", kind="chequing"),
        dict(id="buffer", name="Buffer", kind="savings"),
        dict(id="extra", name="Goals", kind="savings"),
    ]


def test_opening_savings_ignore_spending_and_unknown_balances(household_db, accounts):
    balances = [dict(account_id="bank", amount_cents=20000)]
    with finance_db.transaction(write=True) as conn:
        sync_opening_savings(conn, accounts, balances)
    with finance_db.session() as db:
        assert finance_db.read_savings(db) == finance_db.empty_savings()


def test_opening_savings_keep_zero_balance_after_a_later_sync(household_db, accounts):
    balances = [
        dict(account_id="bank", amount_cents=20000),
        dict(account_id="buffer", amount_cents=0),
    ]
    with finance_db.transaction(write=True) as conn:
        sync_opening_savings(conn, accounts, balances)
    balances[1]["amount_cents"] = 345
    with finance_db.transaction(write=True) as conn:
        sync_opening_savings(conn, accounts, balances)
    with finance_db.session() as db:
        assert finance_db.read_savings(db) == {
            "revision": 1,
            "plan": {"accounts": [{"name": "Buffer", "amount": 0}], "allocations": []},
        }
