from datetime import date

import pytest

import monthly
from serve_dashboard import validate_plan
from settings import load_household


@pytest.fixture
def profile(example_profile):
    return load_household(example_profile)


def sheet_rows(profile):
    labels = monthly.sheet_labels(profile)
    rows = [["", "current", "", 46357]]
    rows.extend([name, "", "", 100] for name in labels)
    rows[8][1] = 30
    rows[9][1] = 20
    rows[10] = [labels[9], 1000, "total", 800]
    rows[11] = [labels[10], 400]
    rows.extend([["left", 550], ["midmonth", 600]])
    return rows


def test_sheet_current_and_history_are_distinct(profile):
    snapshot = monthly.import_sheet(sheet_rows(profile), date(2026, 12, 27), profile=profile)

    assert snapshot["remaining"] == [None] * 7 + [3000, 2000]
    assert snapshot["history"]["2026-12"][-1] == 80000


@pytest.mark.parametrize("row, value", [
    pytest.param(12, 600, id="cash-after-all-bills"),
    pytest.param(13, 550, id="cash-after-midmonth-bills"),
])
def test_sheet_rejects_unbalanced_cash_calculation(profile, row, value):
    rows = sheet_rows(profile)
    rows[row][1] = value

    with pytest.raises(ValueError, match="Monthly formulas changed"):
        monthly.import_sheet(rows, date(2026, 12, 27), profile=profile)


@pytest.mark.parametrize("details", [
    pytest.param("Payment Due Date Jan 15, 2027 Minimum Payment $10.00", id="minimum-only"),
    pytest.param("Payment Due Date Jan 15, 2027 New Balance $200.00 CR", id="credit-balance"),
    pytest.param("New Balance $200.00", id="missing-due-date"),
])
def test_statement_requires_due_date_and_full_balance(profile, details):
    text = f"Scotia Momentum Visa Infinite XXXX 1234 {details}"
    assert monthly.statement_balance(text, profile=profile) is None


def test_statement_uses_full_balance_instead_of_minimum_payment(profile):
    text = (
        "Scotia Momentum Visa Infinite XXXX 1234 Payment Due Date Jan 15, 2027 "
        "Total Minimum Payment $10.00 New Balance = $1,230.42"
    )
    result = monthly.statement_balance(text, profile=profile)
    assert result == dict(card="Card A", due="2027-01-15", amount=123042)


def test_local_overrides_allow_negative_cash_zero_remaining_and_boolean_flag():
    validate_plan({"cash": -125, "remaining-1": 0, "midmonth-0": True})


@pytest.mark.parametrize("invalid, message", [
    pytest.param({"cash": True}, "Invalid amount", id="boolean-cash"),
    pytest.param({"amount-3": -1}, "Invalid amount", id="negative-amount"),
    pytest.param({"remaining-9": 1}, "Unknown field", id="bill-out-of-range"),
    pytest.param({"carry-1": 1}, "Invalid bill setting", id="integer-flag"),
])
def test_invalid_local_overrides_are_rejected(invalid, message):
    with pytest.raises(ValueError, match=message):
        validate_plan(invalid)
