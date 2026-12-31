import pytest


@pytest.mark.api
@pytest.mark.anyio
async def test_demo_uses_only_fictional_spending_without_a_database(open_client, household_dir):
    async with open_client() as client:
        response = await client.get("/api/demo/dashboard")

    assert response.status_code == 200
    report = response.json()
    assert report["net"] == 13375
    assert report["forecast"]["items"][0]["amount"] == 825
    assert len(report["transactions"]) == 5
    assert sum(row["amount"] for row in report["transactions"]) == report["net"]
    assert {row["account"] for row in report["transactions"]} == {"demo-card"}
    assert not list(household_dir.iterdir())
