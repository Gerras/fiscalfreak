"""Check plan validation, revision conflicts and compatibility with legacy endpoints."""
import asyncio

import pytest

import finance_db

pytestmark = [pytest.mark.api, pytest.mark.anyio]


async def test_monthly_and_legacy_share_revisions(client):
    plan = {"cash": -125, "amount-3": 1234, "remaining-3": 0, "carry-3": False}
    update = {"month": "2026-01", "revision": 0, "plan": plan}
    response = await client.put("/api/monthly", json=update)
    assert response.json() == {"revision": 1}
    old = await client.get("/monthly")
    assert old.json() == {"2026-01": {"revision": 1, "plan": plan}}
    assert (await client.get("/api/monthly")).json()["plans"] == old.json()
    assert (await client.put("/monthly", json=update)).status_code == 409
    update.update(revision=1, plan={})
    assert (await client.put("/monthly", json=update)).json() == {"revision": 2}
    assert (await client.get("/monthly")).json()["2026-01"]["plan"] == {}


@pytest.fixture
def savings_plan(household_db):
    saved = {"revision": 3, "plan": {"accounts": [], "allocations": []}}
    with finance_db.session(write=True) as db:
        finance_db.write_plan(db, None, **saved)
    return saved


async def test_savings_conflict_preserves_winner(client, savings_plan):
    plans = [
        {"accounts": [{"name": "Current", "amount": amount}],
         "allocations": [{"name": "Trip", "amount": 43}]}
        for amount in [-123, 555]
    ]
    results = await asyncio.gather(*(
        client.put("/api/savings", json={"revision": savings_plan["revision"], "plan": plan})
        for plan in plans
    ))
    codes = [response.status_code for response in results]
    assert sorted(codes) == [200, 409]
    for path in ["/api/savings", "/savings"]:
        saved = await client.get(path)
        assert saved.json() == {"revision": 4, "plan": plans[codes.index(200)]}


@pytest.mark.parametrize("plan", [
    pytest.param({"cash": True}, id="boolean-cash"),
    pytest.param({"reserve": -1}, id="negative-reserve"),
    pytest.param({"amount-0": 0.5}, id="fractional-cents"),
    pytest.param({"include-1": 1}, id="numeric-include"),
    pytest.param({"remaining-9": 100}, id="unknown-bill"),
    pytest.param({"invented": False}, id="unknown-setting"),
])
async def test_invalid_monthly_plan_does_not_create_a_month(client, plan):
    response = await client.put("/api/monthly", json={
        "month": "2026-01", "revision": 0, "plan": plan,
    })
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid plan"}
    assert (await client.get("/monthly")).json() == {}


async def test_negative_reserve_leaves_saved_month_unchanged(client):
    saved = {"revision": 1, "plan": {"reserve": 500}}
    with finance_db.session(write=True) as db:
        finance_db.write_plan(db, "2027-03", **saved)

    response = await client.put("/api/monthly", json={
        "month": "2027-03", "revision": 1, "plan": {"reserve": -1},
    })
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid plan"}
    current = await client.get("/api/monthly")
    assert current.status_code == 200
    assert current.json()["plans"]["2027-03"] == saved


@pytest.mark.parametrize("name, amount", [
    pytest.param("", 10, id="empty-name"),
    pytest.param("Trip", -1, id="negative-allocation"),
    pytest.param("Trip", "100", id="text-amount"),
    pytest.param("Trip", True, id="boolean-amount"),
])
async def test_invalid_allocation_preserves_savings(client, savings_plan, name, amount):
    response = await client.put("/api/savings", json={
        "revision": 3, "plan": {"accounts": [], "allocations": [{"name": name, "amount": amount}]},
    })
    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid plan"}
    assert (await client.get("/savings")).json() == savings_plan


@pytest.mark.parametrize("headers", [
    pytest.param({"Origin": "https://example.invalid"}, id="foreign-origin"),
    pytest.param({"Sec-Fetch-Site": "cross-site"}, id="cross-site"),
])
async def test_cross_origin_requests_leave_savings_unchanged(client, savings_plan, headers):
    response = await client.put("/api/savings", headers=headers, json=savings_plan)
    assert response.status_code == 403
    assert (await client.get("/savings")).json() == savings_plan
