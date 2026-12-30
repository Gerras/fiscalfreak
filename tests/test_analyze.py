import csv
from datetime import date
from types import SimpleNamespace

import pytest

from analyze import classify, covered, ingest, period, recurring_forecast, summary


def write_export(path, rows):
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow([
            "date", "account", "merchant", "amount", "status", "kind",
            "coverage_start", "coverage_end",
        ])
        writer.writerows(rows)


def report_options(as_of, *, start=None):
    return SimpleNamespace(
        cycle_day=None, start=start, end=None, include_pending=False, as_of=as_of,
    )


def test_overlap_keeps_identical_purchases_and_replaces_pending_charge(tmp_path):
    coverage = ["2026-10-01", "2026-10-31"]
    purchase = ["2026-10-07", "card-1", "store", "12.34", "posted", "expense", *coverage]
    pending = ["2026-10-08", "card-1", "store", "5.00", "pending", "expense", *coverage]
    posted = ["2026-10-08", "card-1", "store", "5.00", "posted", "expense", *coverage]
    refund = ["2026-10-09", "card-1", "store", "-2.00", "posted", "refund", *coverage]
    payment = ["2026-10-10", "bank-1", "visa payment", "20.00", "posted", "transfer", *coverage]
    first, second = tmp_path / "a.csv", tmp_path / "b.csv"
    write_export(first, [purchase, purchase, pending, refund, payment])
    write_export(second, [purchase, purchase, posted, refund, payment])

    rows, coverage = ingest([first, second])

    assert len(rows) == 5
    assert all(row["status"] == "posted" for row in rows)
    assert [row["amount"] for row in rows] == [1234, 1234, 500, -200, 2000]
    rules = [{"pattern": "store", "category": "Groceries", "merchant": "Store"}]
    for row in rows:
        classify(row, rules)
    result, review = summary(rows, coverage, report_options(date(2026, 10, 31)), [])

    assert result["net"] == 2768
    assert result["periods"]["2026-10"]["excluded"]["transfer"] == 2000
    assert result["periods"]["2026-10"]["complete"]
    assert len(review) == 2


@pytest.mark.parametrize("day, expected", [
    pytest.param("2026-10-17", "2026-10", id="closing-day"),
    pytest.param("2026-10-18", "2026-11", id="next-cycle"),
    pytest.param("2026-12-17", "2026-12", id="december-closing-day"),
    pytest.param("2026-12-18", "2027-01", id="new-year-cycle"),
])
def test_cycle_boundary(day, expected):
    key, _, _ = period(date.fromisoformat(day), 17)
    assert key == expected


@pytest.mark.parametrize("as_of, expected", [
    pytest.param(date(2026, 12, 16), (1200, 4800, 1200), id="final-payment-day"),
    pytest.param(date(2026, 12, 27), (0, 4800, 0), id="after-final-payment"),
])
def test_recurring_forecast_includes_monthly_charge_through_final_payment(as_of, expected):
    recurring = [
        dict(name="Annual", amount=48, status="active", frequency="annual"),
        dict(name="Demo monthly", amount=12, status="ending", frequency="monthly",
             final_payment="2026-12-16"),
    ]
    assert recurring_forecast(recurring, as_of)[1:] == expected


def test_repeat_charges_use_history_outside_report_range(tmp_path):
    def charge(day, merchant, amount="10", status="posted", kind="expense"):
        return [day, "card", merchant, amount, status, kind, "2026-11-01", "2026-12-31"]

    path = tmp_path / "charges.csv"
    write_export(path, [
        charge("2026-11-01", "old plan"),
        charge("2026-11-02", "digital"),
        charge("2026-12-01", "old plan"),
        charge("2026-12-02", "digital"),
        charge("2026-12-03", "old plan", "-10", kind="refund"),
        charge("2026-12-04", "old plan", status="pending"),
    ])
    rows, coverage = ingest([path])
    rules = [
        {"pattern": "old plan", "category": "Subscriptions", "merchant": "Old Plan"},
        {"pattern": "digital", "category": "One-time digital purchases"},
    ]
    for row in rows:
        classify(row, rules)
    recurring = [
        dict(name="Old Plan", amount=10, status="cancelled", frequency="monthly",
             review_after="2026-11-01"),
    ]
    options = report_options(date(2026, 12, 31), start=date(2026, 12, 1))

    result, review = summary(rows, coverage, options, recurring)

    assert [row["date"] for row in review] == ["2026-12-01", "2026-12-02", "2026-12-04"]
    assert "after cancellation" in review[0]["review_reason"]
    assert "Repeat one-time" in review[1]["review_reason"]
    assert review[2]["review_reason"] == "Pending, excluded"
    assert result["net"] == 1000
    assert result["forecast"]["monthly"] == 0


def test_unmatched_merchant_is_uncategorized():
    row = dict(description="unknown", amount=100, kind="")
    assert classify(row, [])["category"] == "Uncategorized"


def test_one_day_gap_makes_coverage_incomplete():
    start, end = date(2026, 10, 1), date(2026, 10, 31)
    intervals = [(start, date(2026, 10, 10)), (date(2026, 10, 12), end)]
    assert not covered(intervals, start, end)
