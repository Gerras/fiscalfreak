"""Exercise text PDF imports, shared statement bills and mixed batches."""
from io import BytesIO

import pytest
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

import finance_db
from backend import imports
from test_imports import HEADER, PURCHASE, STALE, commit, csv_file, preview
from test_onboarding_finish import finish, maple, save

pytestmark = [pytest.mark.api, pytest.mark.anyio]

VISA = "Scotia Momentum Visa Infinite XXXX 0012"
DETAILS = "Payment Due Date Mar 17, 2027 New Balance $300.00"
STATEMENT = {"card": "Visa statement", "due": "2027-03-17", "amount": 30000}


def pdf_file(text, name="statement.pdf", *, encrypted=False):
    """Build a fictional first page in memory and use the actual PDF reader."""
    writer = PdfWriter()
    page = writer.add_blank_page(width=612, height=792)
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
    })
    content = DecodedStreamObject()
    content.set_data(f"BT /F1 10 Tf 20 720 Td ({text}) Tj ET".encode("ascii"))
    page.replace_contents(content)
    if encrypted:
        writer.encrypt("fictional")
    result = BytesIO()
    writer.write(result)
    return ("files", (name, result.getvalue(), "application/pdf"))


@pytest.fixture
async def household(client):
    draft = maple()
    draft["accounts"][1]["provider"] = "scotia-visa"
    revision = await save(client, draft)
    assert (await finish(client, revision, acknowledged=True)).status_code == 200
    return client


@pytest.mark.parametrize("provider, heading", [
    pytest.param("scotia-visa", VISA, id="scotia-visa"),
    pytest.param("bmo", "BMO Mastercard Account number 4000 1234 5678 0012", id="bmo"),
    pytest.param("rogers", "Rogers Mastercard Card number 4000 XX** **** 0012", id="rogers"),
])
async def test_pdf_preview_matches_provider_and_card_ending(household, household_db, provider, heading):
    with finance_db.session(write=True) as db:
        db.execute("UPDATE plan_accounts SET provider=? WHERE id='visa'", (provider,))
    before = household_db.read_bytes()
    files = [pdf_file(f"{heading} {DETAILS}")]
    result = await preview(household, files)
    assert result["files"] == [dict(
        name="statement.pdf", status="ready", accounts=["Visa •••• 0012"], rows=0,
        start=None, end=None, explicit=False, error=None, statement=STATEMENT,
    )]
    assert household_db.read_bytes() == before
    response = await commit(household, files, result["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 0, "statements": 1, "skipped": 0, "review": 0}
    monthly = (await household.get("/api/monthly")).json()["snapshot"]
    assert monthly["statements"] == [dict(STATEMENT, billIndex=2)]
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)
        assert tuple(db.execute("SELECT bill_id, due, amount_cents FROM statements").fetchone()) == (
            "card", "2027-03-17", 30000,
        )


async def test_mixed_batch_and_reimport_keep_spending_and_monthly_separate(household, household_dir):
    files = [csv_file(HEADER + PURCHASE), pdf_file(f"{VISA} {DETAILS}")]
    result = await preview(household, files)
    response = await commit(household, files, result["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 1, "statements": 1, "skipped": 0, "review": 1}
    archive = household_dir / "imports/dashboard"
    assert {path.read_bytes() for path in archive.iterdir()} == {file[1][1] for file in files}
    dashboard = (await household.get("/api/dashboard")).json()
    monthly = (await household.get("/api/monthly")).json()
    assert dashboard["net"] == 1234
    assert monthly["snapshot"]["statements"] == [dict(STATEMENT, billIndex=2)]
    assert monthly["snapshot"]["balances"] == {"2027-03-10": 300000}
    assert monthly["snapshot"]["billMonths"]["2027-03"]["2"]["awaitingStatement"]
    again = await preview(household, files)
    assert [item["status"] for item in again["files"]] == ["duplicate", "duplicate"]
    response = await commit(household, files, again["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 0, "statements": 0, "skipped": 2, "review": 1}
    assert (await household.get("/api/dashboard")).json() == dashboard
    assert (await household.get("/api/monthly")).json() == monthly
    assert len(list((household_dir / "backups").glob("*.db"))) == 1
    with finance_db.session() as db:
        assert len(finance_db.read_transactions(db)) == 1
        assert db.execute("SELECT count(*) FROM statements").fetchone()[0] == 1


@pytest.mark.parametrize("file", [
    pytest.param(("files", ("bad.pdf", b"unreadable", "application/pdf")), id="unreadable"),
    pytest.param(pdf_file(f"{VISA} {DETAILS}", encrypted=True), id="encrypted"),
    pytest.param(pdf_file(""), id="image-only"),
    pytest.param(pdf_file(f"Unknown issuer XXXX 0012 {DETAILS}"), id="unsupported"),
    pytest.param(pdf_file(f"BMO Mastercard XXXX 0012 {DETAILS}"), id="wrong-provider"),
    pytest.param(pdf_file(f"{VISA} XXXX 1234 {DETAILS}"), id="another-unknown-card"),
    pytest.param(pdf_file("Scotia Momentum Visa Infinite Payment Due Date Mar 17, 0012 New Balance $10.00"),
                 id="ending-in-date-only"),
    pytest.param(pdf_file("Scotia Momentum Visa Infinite Payment Due Date Mar 17, 2027 New Balance $0012.00"),
                 id="ending-in-balance-only"),
    pytest.param(pdf_file(f"{VISA} {DETAILS} CR"), id="credit"),
    pytest.param(pdf_file(f"{VISA} {DETAILS} Statement Balance $12.00"), id="conflicting-amounts"),
    pytest.param(pdf_file(f"{VISA} {DETAILS} Payment Due Date Mar 18, 2027"), id="conflicting-dates"),
    pytest.param(pdf_file(f"{VISA} Payment Due Date Feb 29, 2027 New Balance $10.00"), id="invalid-date"),
])
async def test_invalid_pdf_blocks_the_whole_batch(household, household_dir, file):
    files = [csv_file(HEADER + PURCHASE), file]
    result = await preview(household, files)
    assert result["files"][1]["status"] == "error"
    assert result["files"][1]["error"]
    assert result["files"][1]["statement"] is None
    response = await commit(household, files, result["token"])
    assert response.status_code == 400
    assert response.json() == {"detail": "Remove the files with errors before importing."}
    assert not (household_dir / "imports/dashboard").exists()
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)
        assert not db.execute("SELECT * FROM statements").fetchall()


async def test_two_cards_sharing_a_bill_supply_only_one_obligation(household):
    with finance_db.session(write=True) as db:
        db.execute("INSERT INTO accounts VALUES ('other')")
        db.execute("""
            INSERT INTO plan_accounts (id, name, provider, last_four, kind)
            VALUES ('other', 'Additional', 'scotia-visa', '5678', 'card')
        """)
        db.execute("INSERT INTO statement_cards VALUES ('other', 'card')")
    files = [pdf_file(f"{VISA} XXXX 5678 {DETAILS}"), pdf_file(f"{VISA} {DETAILS}")]
    result = await preview(household, files)
    assert result["files"][0]["accounts"] == ["Additional •••• 5678", "Visa •••• 0012"]
    assert [item["status"] for item in result["files"]] == ["ready", "duplicate"]
    response = await commit(household, files, result["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 0, "statements": 1, "skipped": 1, "review": 0}
    with finance_db.session() as db:
        assert db.execute("SELECT count(*) FROM statements").fetchone()[0] == 1


async def test_renaming_a_bill_with_duplicate_names_keeps_the_original_slot(household):
    with finance_db.session(write=True) as db:
        db.execute("INSERT INTO accounts VALUES ('other')")
        db.execute("""
            INSERT INTO plan_accounts (id, name, provider, last_four, kind)
            VALUES ('other', 'Additional', 'scotia-visa', '5678', 'card')
        """)
        db.execute("INSERT INTO bills (id, name, position) VALUES ('second', 'Visa statement', 4)")
        db.execute("INSERT INTO statement_cards VALUES ('other', 'second')")
    ambiguous = await preview(household, [pdf_file(f"{VISA} XXXX 5678 {DETAILS}")])
    assert ambiguous["files"][0]["status"] == "error"
    files = [pdf_file(f"{VISA} {DETAILS}")]
    result = await preview(household, files)
    assert (await commit(household, files, result["token"])).status_code == 200
    with finance_db.session(write=True) as db:
        db.execute("UPDATE bills SET name='Renamed' WHERE id='card'")
    monthly = (await household.get("/api/monthly")).json()["snapshot"]
    assert monthly["statements"] == [dict(STATEMENT, card="Renamed", billIndex=2)]
    repeated = await preview(household, files)
    assert repeated["files"][0]["status"] == "duplicate"
    assert repeated["files"][0]["statement"] == dict(STATEMENT, card="Renamed")


async def test_conflicting_saved_statement_and_stale_preview_cannot_change_obligations(household):
    files = [pdf_file(f"{VISA} {DETAILS}")]
    before = await preview(household, files)
    with finance_db.session(write=True) as db:
        db.execute("""
            INSERT INTO statements (source, card, due, amount_cents, bill_id)
            VALUES ('previous.pdf', 'Visa statement', '2027-03-18', 40000, 'card')
        """)
    response = await commit(household, files, before["token"])
    assert response.status_code == 409
    assert response.json() == STALE
    current = await preview(household, files)
    assert current["files"][0]["error"] == "Statements disagree on the balance or due date for this bill and month."
    response = await commit(household, files, current["token"])
    assert response.status_code == 400
    assert response.json() == {"detail": "Remove the files with errors before importing."}
    with finance_db.session() as db:
        assert [tuple(row) for row in db.execute("SELECT due, amount_cents FROM statements")] == [
            ("2027-03-18", 40000),
        ]


async def test_pdf_preserves_manual_payments_and_rejects_a_stale_monthly_revision(household):
    files = [pdf_file(f"{VISA} {DETAILS}")]
    before = await preview(household, files)
    plan = {"amount-2": 25000, "remaining-2": 5000, "cash": 280000}
    response = await household.put("/api/monthly", json=dict(month="2027-03", revision=0, plan=plan))
    assert response.status_code == 200
    stale = await commit(household, files, before["token"])
    assert stale.status_code == 409
    assert stale.json() == STALE
    result = await preview(household, files)
    response = await commit(household, files, result["token"])
    assert response.status_code == 200
    assert response.json() == {"imported": 0, "statements": 1, "skipped": 0, "review": 0}
    with finance_db.session() as db:
        assert finance_db.read_plans(db)["2027-03"] == {"revision": 1, "plan": plan}
        assert db.execute("SELECT count(*) FROM statements").fetchone()[0] == 1


async def test_mixed_archive_failure_rolls_back_both_types(household, household_dir, monkeypatch):
    files = [csv_file(HEADER + PURCHASE), pdf_file(f"{VISA} {DETAILS}")]
    result = await preview(household, files)
    copy = imports.copyfileobj

    def fail_pdf(source, target):
        if target.name.endswith(".pdf"):
            raise OSError("Synthetic disk failure")
        copy(source, target)

    monkeypatch.setattr(imports, "copyfileobj", fail_pdf)
    response = await commit(household, files, result["token"])
    assert response.status_code == 503
    assert response.json() == {"detail": "Household data unavailable. Check the local files and try again."}
    assert not (household_dir / "imports/dashboard").exists()
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)
        assert not db.execute("SELECT * FROM statements").fetchall()
        assert not db.execute("SELECT * FROM exports").fetchall()
