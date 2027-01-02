"""Exercise dashboard reporting and downloads from a disposable SQLite ledger."""
import csv
import datetime as dt

import pytest

import finance_db
from analyze import classify, ingest, summary

pytestmark = [pytest.mark.api, pytest.mark.anyio]


@pytest.fixture
def partial_cycle(migrated_db, household_dir):
    source = household_dir / "input.csv"
    source.write_text(
        "date,account,merchant,amount,status,kind,coverage_start,coverage_end\n"
        "2026-01-03,card,Digital,2.45,posted,expense,2026-01-01,2026-02-28\n"
        "2026-01-20,card,Digital,2.45,posted,expense,2026-01-01,2026-02-28\n"
        "2026-01-21,card,Market,-1.25,posted,refund,2026-01-01,2026-02-28\n"
        "2026-01-22,card,Market,3.00,pending,expense,2026-01-01,2026-02-28\n"
        "2026-01-23,card,Payment,-4.90,posted,transfer,2026-01-01,2026-02-28\n"
        "2026-02-02,card,Market,9.00,posted,expense,2026-01-01,2026-02-28\n",
        encoding="utf-8")
    recurring = [dict(name="Annual", amount=19.99, category="Other",
                      status="active", frequency="annual")]
    options = finance_db.ReportOptions(
        start=dt.date(2026, 1, 18), end=dt.date(2026, 1, 31), cycle_day=17,
        include_pending=True, as_of=dt.date(2026, 1, 25),
    )
    with finance_db.transaction(write=True) as connection:
        db = connection.connection.driver_connection
        rows, coverage = ingest([source], db)
        for row in rows:
            classify(row, [dict(pattern="digital", category="One-time digital purchases"),
                           dict(pattern="market", category="Groceries")])
        summary(rows, coverage, finance_db.ReportOptions(), recurring)
        finance_db.save_transactions(db, rows)
        finance_db.write_rules(connection, "recurring", recurring)
        finance_db.save_report_options(db, options)
    source.unlink()


@pytest.mark.usefixtures("partial_cycle")
async def test_dashboard_returns_annual_forecast_in_cents(migrated_client):
    response = await migrated_client.get("/api/dashboard")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    forecast = response.json()["forecast"]
    assert forecast["items"][0]["amount"] == 1999
    assert forecast["annual"] == 1999
    assert forecast["as_of"] == "2026-01-25"


@pytest.mark.usefixtures("partial_cycle")
async def test_spending_and_dashboard_agree_on_partial_cycle_net(migrated_client):
    dashboard = (await migrated_client.get("/api/dashboard")).json()
    assert dashboard["coverage"]["card"] == [["2026-01-01", "2026-02-28"]]
    assert dashboard["cycle_day"] == 17
    assert dashboard["net"] == 420
    period = dashboard["periods"]["2026-02"]
    assert period["excluded"] == {"transfer": -490}
    assert period["groceries"] == {"market": 175}

    # The selected window covers only the January portion of the February cycle.
    spending = (await migrated_client.get("/api/spending?period=2026-02")).json()
    assert spending["period"] == "2026-02"
    transactions = spending["transactions"]
    assert [row["amount"] for row in transactions] == [245, -125, 300]
    assert transactions[-1]["status"] == "pending"
    assert sum(row["amount"] for row in transactions) == dashboard["net"]
    outside = await migrated_client.get("/api/spending?period=2026-01")
    assert outside.json()["transactions"] == []

    page = (await migrated_client.get("/api/spending/transactions?period=2026-02&page_size=1")).json()
    assert page["filtered_net_cents"] == dashboard["net"]
    assert page["total_count"] == 3
    totals = (await migrated_client.get("/api/spending/summary?period=2026-02")).json()
    assert totals["largest"]["status"] == "pending"
    assert sum(totals["daily"].values()) == dashboard["net"]


@pytest.mark.usefixtures("partial_cycle")
async def test_review_download_matches_flagged_transaction_ids(migrated_client):
    dashboard = (await migrated_client.get("/api/dashboard")).json()
    assert dashboard["review_count"] == 1
    assert "review" not in dashboard
    queue = (await migrated_client.get("/api/review")).json()
    assert queue["total_count"] == dashboard["review_count"]
    assert queue["attention_count"] == queue["pending_count"] == 1
    assert "Repeat one-time purchase" in queue["items"][0]["review_reason"]
    pending = (await migrated_client.get("/api/review?queue=pending")).json()
    assert pending["total_count"] == 1
    assert pending["items"][0]["review_reason"] == "Pending"
    assert pending["items"][0]["account"] == "card"
    assert pending["items"][0]["amount"] == 300

    review = await migrated_client.get("/review.csv")
    assert "attachment" in review.headers["content-disposition"]
    flagged = list(csv.DictReader(review.text.splitlines()))
    assert [row["id"] for row in flagged] == [queue["items"][0]["id"]]
    assert flagged[0]["sources"] == "input.csv"


@pytest.mark.usefixtures("partial_cycle")
async def test_downloads_read_sqlite_without_writing_report_files(migrated_client, migrated_db, household_dir):
    original = migrated_db.read_bytes()
    assert not (household_dir / "reports").exists()
    review = await migrated_client.get("/review.csv")
    assert review.status_code == 200
    ledger = await migrated_client.get("/ledger.csv")
    assert ledger.status_code == 200
    exported = list(csv.DictReader(ledger.text.splitlines()))
    assert [row["amount_cad"] for row in exported] == ["2.45", "-1.25", "3.00", "-4.90"]
    assert migrated_db.read_bytes() == original
    assert not (household_dir / "reports").exists()


@pytest.mark.usefixtures("partial_cycle")
async def test_dashboard_reflects_committed_edits_without_rerunning_analysis(migrated_client):
    original = (await migrated_client.get("/api/dashboard")).json()
    assert original["net"] == 420
    with finance_db.transaction(write=True) as connection:
        finance_db.save_report_options(connection.connection.driver_connection, finance_db.ReportOptions())
        finance_db.write_rules(connection, "recurring", [])
    refreshed = (await migrated_client.get("/api/dashboard")).json()
    assert refreshed["cycle_day"] is None
    assert refreshed["forecast"]["annual"] == 0
    assert refreshed["net"] == 1265
    assert refreshed["periods"]["2026-01"]["pending"] == 300
    january = await migrated_client.get("/api/spending?period=2026-01")
    assert [row["amount"] for row in january.json()["transactions"]] == [245, 245, -125]


async def test_empty_dashboard_and_retired_snapshot(client):
    response = await client.get("/api/dashboard")
    assert response.status_code == 200
    assert response.json()["net"] == 0
    assert "review" not in response.json()
    assert (await client.get("/api/review")).json()["items"] == []
    assert (await client.get("/snapshot.html")).status_code == 404
    assert (await client.get("/review.csv")).text.count("\n") == 1


@pytest.mark.parametrize("path", [
    "/finance.db", "/imports/", "/config/savings.json", "/backups/",
    "/data/finance.db", "/config/household.local.json", "/.env",
])
async def test_private_paths_are_unavailable(client, path):
    assert (await client.get(path)).status_code == 404
