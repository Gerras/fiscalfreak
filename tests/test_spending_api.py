"""Reconcile spending, transaction pages and review flags across the HTTP API."""
import csv

import pytest

import finance_db
from analyze import classify, ingest, summary

pytestmark = [pytest.mark.api, pytest.mark.anyio]


@pytest.fixture
def cycle_ledger(household_db, household_dir):
    source = household_dir / "synthetic.csv"
    source.write_text(
        "date,account,merchant,amount,status,kind\n"
        "2025-12-17,a,Cafe,3.00,posted,expense\n"
        "2025-12-18,a,Cafe,4.25,posted,expense\n"
        "2025-12-18,a,Cafe,4.25,posted,expense\n"
        "2025-12-19,a,Rewards,-2.00,posted,reward\n"
        "2025-12-20,b,Income,-300.00,posted,income\n"
        "2025-12-21,b,Unknown,7.99,posted,review\n"
        "2025-12-22,b,Card payment,100.00,posted,transfer\n"
        "2026-01-17,b,Store,-11.50,posted,refund\n"
        "2026-01-18,a,Cafe,1.00,posted,expense\n", encoding="utf-8")
    with finance_db.session(write=True) as db:
        rows, coverage = ingest([source], db)
        for row in rows:
            classify(row, [dict(pattern="cafe", merchant="Sample Cafe", category="Dining")])
        summary(rows, coverage, finance_db.ReportOptions(), [])
        finance_db.save_transactions(db, rows)
        finance_db.save_report_options(db, finance_db.ReportOptions(cycle_day=17))


@pytest.mark.usefixtures("cycle_ledger")
async def test_spending_reconciles_cycles_and_preserves_duplicates(client, household_db):
    before = household_db.read_bytes()
    periods = (await client.get("/api/dashboard")).json()["periods"]
    assert periods["2026-01"]["total"] == -300
    for period, totals in periods.items():
        response = await client.get("/api/spending", params={"period": period})
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        transactions = response.json()["transactions"]
        assert sum(row["amount"] for row in transactions) == totals["total"]
        if period == "2026-01":
            assert [row["amount"] for row in transactions] == [425, 425, -1150]
            assert len({row["id"] for row in transactions}) == 3
            assert transactions[0] == {
                "id": transactions[0]["id"], "date": "2025-12-18", "account": "a",
                "merchant": "Sample Cafe", "description": "cafe", "amount": 425,
                "category": "Dining", "kind": "expense", "status": "posted",
            }
    assert household_db.read_bytes() == before


@pytest.mark.usefixtures("cycle_ledger")
async def test_sorted_pages_keep_tied_transactions_and_full_net(client, household_db):
    before = household_db.read_bytes()
    url = "/api/spending/transactions"
    params = dict(period="2026-01", page_size=1, sort_by="amount", sort_direction="asc")
    pages = [(await client.get(url, params=dict(params, page=n))).json() for n in (1, 2, 3)]
    assert [p["items"][0]["amount"] for p in pages] == [-1150, 425, 425]
    assert len({p["items"][0]["id"] for p in pages}) == 3
    for page in pages:
        assert page["total_count"] == 3
        assert page["total_pages"] == 3
        assert page["filtered_net_cents"] == -300
    assert (await client.get(url, params=dict(params, page=99))).json() == pages[-1]
    assert household_db.read_bytes() == before


@pytest.mark.usefixtures("cycle_ledger")
async def test_review_page_counts_all_downloaded_flags(client, household_db):
    before = household_db.read_bytes()
    queue = (await client.get("/api/review?page_size=1&sort_by=amount&sort_direction=asc")).json()
    assert queue["items"][0]["amount"] == -1150
    download = await client.get("/review.csv")
    assert queue["total_count"] == len(list(csv.DictReader(download.text.splitlines())))
    assert household_db.read_bytes() == before


@pytest.fixture
def filter_ledger(household_db):
    with finance_db.session(write=True) as db:
        db.execute("INSERT INTO accounts VALUES ('card')")
        db.execute("INSERT INTO accounts VALUES ('cash')")
        db.executemany(
            """INSERT INTO transactions
            (id, account, date, description, amount_cents, status, kind, merchant, category)
            VALUES (?, ?, ?, ?, ?, 'posted', ?, ?, ?)""", [
                ('a', 'card', '2026-01-04', 'CAFE #334', 425, 'expense', 'Café', 'Dining'),
                ('b', 'card', '2026-01-04', 'CAFE #334', -425, 'refund', 'Café', 'Dining'),
                ('c', 'card', '2026-01-04', 'Market %', 300, 'expense', 'Shop', 'Dining'),
                ('d', 'card', '2026-01-05', 'Market', 1000, 'expense', 'Shop', 'Groceries'),
                ('e', 'cash', '2026-01-05', 'food', 250, 'expense', 'Cafe 2', 'Dining'),
            ])


@pytest.mark.usefixtures("filter_ledger")
async def test_summary_tracks_category_and_merchant_matches_by_day(client):
    params = dict(period="2026-01", category="Dining", merchant="Shop")
    info = (await client.get("/api/spending/summary", params=params)).json()
    assert info["daily"] == {"2026-01-04": 300, "2026-01-05": 1250}
    assert info["largest"]["id"] == "d"
    assert info["categories"] == {"Dining": 300, "Groceries": 1000}
    assert info["merchants"] == {"Café": 0, "Shop": 300, "Cafe 2": 250}
    assert info["day_matches"]["2026-01-05"] == dict(category=True, merchant=True, both=False)
    assert info["day_matches"]["2026-01-04"]["both"]


@pytest.mark.usefixtures("filter_ledger")
async def test_summary_filters_merchant_options_without_hiding_accounts(client):
    params = dict(period="2026-01", category="Dining", account="card", merchant="", search="%", day="")
    narrowed = (await client.get("/api/spending/summary", params=params)).json()
    assert narrowed["merchants"] == {"Shop": 300}
    assert narrowed["transaction_count"] == 5
    assert narrowed["accounts"] == ["card", "cash"]


@pytest.fixture
def cafe_filters(filter_ledger):
    return dict(period="2026-01", category="Dining", merchant="Café", account="card", day="2026-01-04")


@pytest.mark.parametrize("term", [
    pytest.param(" #334 ", id="trim-description"),
    pytest.param("CAFÉ", id="case-insensitive-merchant"),
])
async def test_search_totals_include_refunds_on_other_pages(client, cafe_filters, term):
    query = dict(cafe_filters, search=term, page_size=1)
    page = (await client.get("/api/spending/transactions", params=query)).json()
    assert page["total_count"] == 2
    assert page["filtered_net_cents"] == 0
    assert len(page["items"]) == 1


@pytest.mark.parametrize("change", [
    pytest.param({"account": "cash"}, id="account"),
    pytest.param({"merchant": "Cafe 2"}, id="merchant"),
    pytest.param({"day": "2026-01-05"}, id="day"),
    pytest.param({"search": "%"}, id="literal-percent"),
    pytest.param({"category": "Groceries"}, id="category"),
])
async def test_transaction_filters_must_all_match(client, cafe_filters, change):
    params = {**cafe_filters, **change}
    result = (await client.get("/api/spending/transactions", params=params)).json()
    assert result["items"] == []
    assert result["total_count"] == 0
    assert result["filtered_net_cents"] == 0


TABLES = [
    pytest.param("/api/spending/transactions", {"period": "2026-02"}, id="spending"),
    pytest.param("/api/review", {}, id="review"),
]


@pytest.mark.parametrize("url, params", TABLES)
@pytest.mark.parametrize("bad", [
    pytest.param({"page": 0}, id="zero-page"),
    pytest.param({"page_size": 101}, id="oversized-page"),
    pytest.param({"sort_direction": "invalid"}, id="invalid-direction"),
    pytest.param({"sort_by": "unknown"}, id="unknown-sort"),
])
async def test_tables_reject_invalid_queries(client, url, params, bad):
    response = await client.get(url, params={**params, **bad})
    assert response.status_code == 422


@pytest.mark.parametrize("url, params", TABLES)
async def test_empty_tables_reset_to_first_page(client, url, params):
    empty = (await client.get(url, params={**params, "page": 8})).json()
    assert empty["items"] == []
    assert empty["page"] == 1
    assert empty["total_pages"] == 0


async def test_empty_summary_has_no_largest_purchase_or_daily_totals(client):
    summary = (await client.get("/api/spending/summary?period=2026-02")).json()
    assert summary["largest"] is None
    assert summary["daily"] == {}


@pytest.mark.parametrize("params", [
    pytest.param({}, id="missing-period"),
    pytest.param({"period": "2026-00"}, id="zero-month"),
    pytest.param({"period": "2026-13"}, id="month-thirteen"),
    pytest.param({"period": "2026-2"}, id="unpadded-month"),
    pytest.param({"period": "2026-01-01"}, id="full-date"),
])
async def test_spending_rejects_invalid_periods(client, params):
    response = await client.get("/api/spending", params=params)
    assert response.status_code == 422


async def test_spending_returns_empty_month(client):
    empty = await client.get("/api/spending?period=2024-02")
    assert empty.json() == {"period": "2024-02", "transactions": []}
