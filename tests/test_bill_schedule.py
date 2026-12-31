"""Repeated bills use per-payment amounts and one monthly outstanding balance."""
import pytest

from test_onboarding_finish import cash_only, finish, maple, review, save
from test_settings_plan import change, read

pytestmark = [pytest.mark.api, pytest.mark.anyio]


def mortgage(**changes):
    row = dict(maple()["bills"]["rows"][0], name="Mortgage", frequency="biweekly",
               due="2027-03-01", amount="1000", remaining="2000")
    return dict(row, **changes)


def plan_with_bill(**changes):
    draft = cash_only()
    draft["accounts"][0]["balance"] = "5000"
    draft["bills"] = dict(answer="listed", rows=[mortgage(**changes)])
    return draft


@pytest.mark.parametrize(("changes", "dates"), [
    pytest.param(dict(frequency="weekly", due="2027-02-22"), [1, 8, 15, 22, 29], id="five-mondays"),
    pytest.param({}, [1, 15, 29], id="three-fortnights"),
    pytest.param(dict(due="2027-03-08"), [8, 22], id="other-fortnight"),
    pytest.param(dict(frequency="twice-monthly", due="", day="15", secondDay="31"),
                 [15, 31], id="fixed-days"),
])
async def test_review_counts_every_schedule_date_once(client, changes, dates):
    revision = await save(client, plan_with_bill(**changes))
    result = await review(client, revision)
    assert [row["due"] for row in result["obligations"]] == [f"2027-03-{n:02d}" for n in dates]
    assert result["costs_cents"] == result["known_bills_cents"] == len(dates) * 100000
    assert result["costs"][0]["amount_cents"] == 100000
    assert result["known_remaining_bills_cents"] == 200000
    assert result["available_cents"] == 300000


async def test_partial_amount_is_applied_to_oldest_payment_first(client):
    result = await review(client, await save(client, plan_with_bill(remaining="1550.25")))
    assert [row["remaining_cents"] for row in result["obligations"]] == [0, 55025, 100000]


@pytest.mark.parametrize("changes", [
    dict(due=""), dict(remaining="3000.01"), dict(frequency="weekly", due="2027-02-29"),
    dict(frequency="twice-monthly", due="", day="1", secondDay="01"),
    dict(frequency="twice-monthly", due="", day="15"),
    dict(frequency="biweekly", day="10"), dict(amount="10000000000"),
])
async def test_invalid_schedule_blocks_finish(client, changes):
    revision = await save(client, plan_with_bill(**changes))
    assert (await review(client, revision))["page"] == "bills"
    assert (await finish(client, revision, True)).status_code == 400


async def test_per_payment_schedule_survives_finish_and_settings_edit(client):
    revision = await save(client, plan_with_bill(due="2027-02-15"))
    response = await finish(client, revision, True)
    assert response.status_code == 200
    assert response.json()["bills"] == 1
    current = await read(client)
    assert current["readOnlyReason"] is None
    section = current["plan"]["bills"]
    bill = section["rows"][0]
    assert (bill["due"], bill["amount"], bill["remaining"]) == ("2027-02-15", "1000.00", "2000.00")
    snapshot = (await client.get("/api/monthly")).json()["snapshot"]
    assert snapshot["billDefaults"][0]["schedule"]["amount"] == 100000
    assert snapshot["billMonths"]["2027-03"]["0"]["amount"] == 300000
    bill.update(frequency="twice-monthly", day="15", secondDay="31", due="", remaining="1000.00")
    assert (await change(client, current, "bills", section)).status_code == 200
    assert (await read(client))["plan"]["bills"] == section
    snapshot = (await client.get("/api/monthly")).json()["snapshot"]
    assert snapshot["billDefaults"][0]["schedule"]["secondDay"] == "31"
    assert snapshot["billMonths"]["2027-03"]["0"]["remaining"] == 100000


async def test_mixed_bill_order_preserves_month_end_in_a_short_month(client):
    draft = maple()
    draft["bills"]["rows"].append(mortgage(
        id="loan", frequency="twice-monthly", due="", day="30", secondDay="31",
    ))
    revision = await save(client, draft)
    assert (await finish(client, revision, True)).status_code == 200
    current = await read(client)
    assert current["readOnlyReason"] is None
    assert current["plan"]["bills"]["rows"][-1]["secondDay"] == "31"
