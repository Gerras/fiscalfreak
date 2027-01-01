"""Round-trip section edits through the onboarding and Settings APIs."""
import asyncio
from copy import deepcopy

import pytest

import finance_db
from test_onboarding_finish import finish, maple, save

pytestmark = [pytest.mark.api, pytest.mark.anyio]
PATH = "/api/settings/plan"


@pytest.fixture
async def established(client):
    draft = maple()
    draft["accounts"].append(dict(draft["accounts"][0], id="extra", name="Wallet", balance="80"))
    draft["services"]["rows"].append(dict(
        draft["services"]["rows"][1], id="gym", name="Gym", paymentId="bank",
        amount="25", remaining="0", due="2027-03-14",
    ))
    revision = await save(client, draft)
    assert (await finish(client, revision, acknowledged=True)).status_code == 200
    return await read(client)


async def read(client):
    response = await client.get(PATH)
    assert response.status_code == 200
    return response.json()


async def change(client, current, section, values):
    return await client.put(PATH, json=dict(
        revision=current["revision"], edit=dict(section=section, values=values),
    ))


async def test_reads_typed_plan_with_distinct_direct_and_linked_services(client, established):
    assert established["revision"] == 0
    assert established["readOnlyReason"] is None
    assert established["archivedAccounts"] == []
    plan = established["plan"]
    assert plan["household"] == maple()["household"]
    assert plan["accounts"][0]["balance"] == "3000.00"
    assert plan["income"]["rows"][0]["amount"] == "2500.00"
    assert plan["bills"]["rows"][2]["awaitingStatement"] is True
    assert plan["bills"]["rows"][2]["amount"] == ""
    assert plan["services"]["rows"][0]["billId"] == "web"
    assert plan["services"]["rows"][0]["amount"] == ""
    assert plan["services"]["rows"][2]["billId"] == ""
    assert plan["services"]["rows"][2]["paymentId"] == "bank"
    assert plan["services"]["rows"][2]["remaining"] == "0.00"
    assert plan["savings"]["reserve"] == "500.00"
    assert established["overrides"] == {"2027-03": {"revision": 0, "plan": {}}}


async def test_sections_save_independently_and_survive_reopen(client, established, open_client):
    current = established
    for name, field, value in [
        ("household", "name", "New home"),
        ("income", "amount", "2300.05"),
        ("bills", "remaining", "750.55"),
        ("services", "name", "Home internet"),
        ("savings", "reserve", "0.00"),
    ]:
        section = current["plan"][name]
        row = section["rows"][0] if "rows" in section and name != "savings" else section
        row[field] = value
        response = await change(client, current, name, section)
        assert response.status_code == 200
        assert response.json()["revision"] == current["revision"] + 1
        assert response.json()["plan"] == current["plan"]
        current = response.json()
    async with open_client() as reopened:
        assert await read(reopened) == current
        assert (await reopened.get("/api/onboarding")).json()["state"] == "established"
    with finance_db.session() as db:
        assert not finance_db.read_transactions(db)
        assert db.execute("SELECT reserve_cents FROM household").fetchone()[0] == 0
        assert db.execute("SELECT amount_cents FROM income").fetchone()[0] == 230005
        assert db.execute("SELECT remaining_cents FROM bill_months WHERE bill_id='rent'").fetchone()[0] == 75055


async def test_import_formats_survive_settings_edits_with_the_same_account_ids(client, established):
    accounts = established["plan"]["accounts"]
    accounts[0]["provider"] = "scotia-bank"
    accounts[1]["provider"] = "scotia-visa"
    response = await change(client, established, "accounts", accounts)
    assert response.status_code == 200
    assert response.json()["plan"]["accounts"] == accounts
    # A client from before the import selector can still edit account names.
    accounts[1].pop("provider")
    accounts[1]["name"] = "Travel"
    updated = await change(client, response.json(), "accounts", accounts)
    assert updated.status_code == 200
    assert (await read(client)) == updated.json()
    assert updated.json()["plan"]["accounts"][1]["provider"] == "scotia-visa"
    with finance_db.session() as db:
        rows = db.execute("SELECT id, provider, last_four FROM plan_accounts ORDER BY position")
        assert [tuple(row) for row in rows] == [
            ("bank", "scotia-bank", "0012"), ("visa", "scotia-visa", "0012"), ("save", None, "0012"),
            ("extra", None, "0012"),
        ]


@pytest.mark.parametrize("index, changes, message", [
    pytest.param(0, dict(provider="scotia-bank", lastFour=""),
                 "Enter the last four digits for the import format.", id="missing-ending"),
    pytest.param(0, dict(provider="rogers"), "Choose an import format for this account type.",
                 id="card-format-on-bank"),
    pytest.param(3, dict(provider="scotia-bank"), "Use a different import format or last four digits.",
                 id="duplicate-bank"),
])
async def test_invalid_import_mapping_preserves_settings(client, established, index, changes, message):
    accounts = deepcopy(established["plan"]["accounts"])
    accounts[0]["provider"] = "scotia-bank"
    accounts[index].update(changes)
    response = await change(client, established, "accounts", accounts)
    assert response.status_code == 400
    assert response.json() == {"detail": message}
    assert await read(client) == established


async def test_archive_excludes_spending_cash_and_preserves_history(client, established):
    accounts = established["plan"]["accounts"]
    accounts[0].update(name="Morning", balance="3050.51", balanceDate="2027-03-11")
    accounts.pop()
    response = await change(client, established, "accounts", accounts)
    assert response.status_code == 200
    assert response.json()["archivedAccounts"] == ["extra"]
    assert response.json()["plan"]["accounts"] == accounts
    assert (await read(client)) == response.json()
    monthly = (await client.get("/api/monthly")).json()["snapshot"]
    assert monthly["balances"] == {"2027-03-10": 300000, "2027-03-11": 305051}
    with finance_db.session() as db:
        rows = db.execute("SELECT account_id, amount_cents FROM account_balances ORDER BY account_id, as_of")
        assert [tuple(row) for row in rows] == [
            ("bank", 300000), ("bank", 305051), ("extra", 8000), ("save", 120000),
        ]
        assert db.execute("SELECT archived FROM plan_accounts WHERE id='extra'").fetchone()[0] == 1


async def test_update_linked_bill_and_direct_service_keeps_register_and_positions(client, established):
    bills = established["plan"]["bills"]
    bills["rows"][1].update(amount="85.75", remaining="10")
    bills["rows"].reverse()
    response = await change(client, established, "bills", bills)
    assert response.status_code == 200
    current = response.json()
    services = current["plan"]["services"]
    services["rows"][2].update(name="Fitness", amount="29.50")
    response = await change(client, current, "services", services)
    assert response.status_code == 200
    assert response.json()["plan"]["services"] == services
    assert (await client.get("/api/dashboard")).json()["forecast"]["monthly_equivalent"] == 13525
    with finance_db.session() as db:
        rows = db.execute("SELECT id, position FROM bills ORDER BY position")
        assert [tuple(row) for row in rows] == [("rent", 0), ("web", 1), ("card", 2), ("service:gym", 3)]
        rows = db.execute("SELECT id, commitment_id FROM services ORDER BY legacy_position")
        assert [tuple(row) for row in rows] == [("net", "bill:web"), ("tv", "service:tv"), ("gym", "service:gym")]
        rows = db.execute("SELECT name, amount_cents FROM recurring ORDER BY position")
        assert [tuple(row) for row in rows] == [("Internet", 8575), ("Orchard TV", 2000), ("Fitness", 2950)]


async def test_monthly_edits_invalidate_stale_settings_and_survive_default_changes(client, established):
    override = {"amount-0": 120000, "remaining-0": 0, "reserve": 15000, "include-1": False}
    saved = await client.put("/api/monthly", json={"month": "2027-03", "revision": 0, "plan": override})
    assert saved.json() == {"revision": 1}
    bills = established["plan"]["bills"]
    bills["rows"][0].update(name="Lease", amount="1700", remaining="1500")
    stale = await change(client, established, "bills", bills)
    assert stale.status_code == 409
    assert stale.json() == {"detail": "This plan was updated in another tab."}
    current = await read(client)
    assert current["plan"]["bills"]["rows"][0]["name"] == "Rent"
    response = await change(client, current, "bills", bills)
    assert response.status_code == 200
    assert response.json()["overrides"]["2027-03"] == {"revision": 2, "plan": override}
    monthly = (await client.get("/api/monthly")).json()
    assert monthly["snapshot"]["names"][0] == "Lease"
    assert monthly["plans"] == response.json()["overrides"]


@pytest.mark.parametrize("section, field, value, message", [
    ("household", "firstMonth", "2027-04", "Keep the original first planning month."),
    ("income", "accountId", "missing", "Select a deposit account for each income source."),
    ("bills", "remaining", "1500.01", "The amount still due cannot exceed the total."),
    ("services", "billId", "missing", "Link each service to a different regular bill."),
    ("savings", "destinationId", "missing", "Choose a different destination outside spending cash."),
    ("accounts", "balance", "17.", "Enter a complete amount in CAD."),
])
async def test_invalid_edit_keeps_all_sections(client, established, section, field, value, message):
    target = deepcopy(established["plan"][section])
    row = target[0] if section == "accounts" else target if section == "household" else target["rows"][0]
    row[field] = value
    response = await change(client, established, section, target)
    assert response.status_code == 400
    assert response.json() == {"detail": message}
    assert await read(client) == established


@pytest.mark.parametrize("name, index, message", [
    ("accounts", 0, "Select a deposit account for each income source."),
    ("bills", 0, "Keep existing bills and their history."),
    ("services", 2, "Keep existing bills and their history."),
])
async def test_rejects_dangling_or_historical_removal(client, established, name, index, message):
    values = deepcopy(established["plan"][name])
    (values if name == "accounts" else values["rows"]).pop(index)
    response = await change(client, established, name, values)
    assert response.status_code == 400
    assert response.json() == {"detail": message}
    assert await read(client) == established


async def test_reassigned_service_commitment_is_rejected_before_writes(client, established):
    services = deepcopy(established["plan"]["services"])
    services["rows"][0]["id"] = "newid"
    response = await change(client, established, "services", services)
    assert response.status_code == 400
    assert response.json() == {"detail": "Keep each commitment with its original service."}
    assert await read(client) == established


async def test_linked_register_edit_cannot_be_overwritten_by_an_unrelated_service(client, established):
    with finance_db.transaction(write=True) as connection:
        rules = finance_db.read_rules(connection.connection.driver_connection, "recurring")
        finance_db.write_rules(connection, "recurring", [
            dict(rules[0], id="net", amount=123), dict(rules[1], id="tv"), dict(rules[2], id="gym"),
        ])
    current = await read(client)
    assert current["revision"] == 1
    assert current["readOnlyReason"] == (
        "A recurring cost differs from its saved bill. Reconcile the amounts and dates before editing."
    )
    services = deepcopy(current["plan"]["services"])
    services["rows"][1]["name"] = "TV"
    response = await change(client, current, "services", services)
    assert response.status_code == 409
    assert response.json() == {"detail": current["readOnlyReason"]}
    assert await read(client) == current
    assert (await client.get("/api/dashboard")).json()["forecast"]["monthly_equivalent"] == 16800
    with finance_db.session() as db:
        assert db.execute("SELECT amount_cents FROM bill_months WHERE bill_id='web'").fetchone()[0] == 8000


async def test_removed_direct_debit_in_register_is_read_only(client, established):
    with finance_db.transaction(write=True) as connection:
        rules = finance_db.read_rules(connection.connection.driver_connection, "recurring")
        finance_db.write_rules(connection, "recurring", [
            dict(rules[0], id="net"), dict(rules[1], id="tv"),
        ])
    current = await read(client)
    assert current["revision"] == 1
    assert current["readOnlyReason"] == "This household lacks a complete editable plan."
    response = await change(client, current, "household", maple()["household"])
    assert response.status_code == 409
    assert response.json() == {"detail": current["readOnlyReason"]}
    assert await read(client) == current


async def test_concurrent_edits_keep_winning_revision(client, established):
    household = established["plan"]["household"]
    changes = [dict(household, name=name) for name in ("Brook", "Cedar")]
    results = await asyncio.gather(*(change(client, established, "household", values) for values in changes))
    codes = [response.status_code for response in results]
    assert sorted(codes) == [200, 409]
    winner = results[codes.index(200)].json()
    assert winner["revision"] == 1
    assert winner["plan"]["household"] == changes[codes.index(200)]
    assert await read(client) == winner


async def test_failed_commit_preserves_register_and_retry_succeeds(client, established):
    with finance_db.session(write=True) as db:
        db.execute("""CREATE TRIGGER reject_save AFTER UPDATE OF plan_revision ON household
                      BEGIN SELECT RAISE(ABORT, 'failed'); END""")
        rules = finance_db.read_rules(db, "recurring")
    services = established["plan"]["services"]
    services["rows"][1]["amount"] = "10.55"
    response = await change(client, established, "services", services)
    assert response.status_code == 503
    assert response.json() == {"detail": "Household data unavailable. Check the local files and try again."}
    with finance_db.session(write=True) as db:
        assert finance_db.read_rules(db, "recurring") == rules
        db.execute("DROP TRIGGER reject_save")
    assert (await read(client))["plan"]["services"]["rows"][1]["amount"] == "20.00"
    assert (await change(client, established, "services", services)).status_code == 200
    assert (await read(client))["plan"]["services"]["rows"][1]["amount"] == "10.55"


async def test_unfinished_setup_and_legacy_data_are_protected(client):
    assert (await client.get(PATH)).status_code == 409
    with finance_db.session(write=True) as db:
        db.execute("INSERT INTO household (id, state, first_month) VALUES (1, 'established', '2027-03')")
        db.execute("INSERT INTO bills (id, name, position, legacy_index) VALUES ('legacy', 'Rent', 0, 0)")
        finance_db.write_plan(db, "2027-03", 1, {"amount-0": 10000, "remaining-0": 0})
    existing = await read(client)
    assert existing["readOnlyReason"] == "Complete the legacy plan’s account details and reserve before editing."
    assert existing["overrides"]["2027-03"]["plan"] == {"amount-0": 10000, "remaining-0": 0}
    response = await change(client, existing, "household", maple()["household"])
    assert response.status_code == 409
    assert response.json() == {"detail": existing["readOnlyReason"]}
    assert await read(client) == existing


@pytest.fixture
async def migrated_plan(client):
    """Model an imported account mapping and an existing register with two planned payments."""
    draft = maple()
    draft["services"] = dict(answer="none", rows=[])
    assert (await finish(client, await save(client, draft), acknowledged=True)).status_code == 200
    with finance_db.transaction(write=True) as connection:
        db = connection.connection.driver_connection
        bank = "bank:demo*0012"
        db.execute("INSERT INTO accounts (id) VALUES (?)", (bank,))
        db.execute("UPDATE plan_accounts SET id=?, provider='scotia-bank' WHERE id='bank'", (bank,))
        db.execute("UPDATE account_balances SET account_id=? WHERE account_id='bank'", (bank,))
        db.execute("UPDATE income SET destination_id=?", (bank,))
        db.execute("UPDATE bills SET funding_id=?, legacy_index=position", (bank,))
        db.execute("UPDATE contributions SET source_id=?", (bank,))
        db.execute("""INSERT INTO bills (id, name, position, legacy_index, exclude_from)
                      VALUES ('past', 'Old fees', 3, 3, '2027-03')""")
        db.execute("""INSERT INTO bill_months (bill_id, month, amount_cents, remaining_cents, due)
                      VALUES ('past', '2027-03', 5400, 0, '2027-03-01')""")
        finance_db.write_rules(connection, "recurring", [
            dict(name="Old membership", amount=10, status="cancelled", frequency="monthly",
                 review_after="2027-02-01", note="Cancelled"),
            dict(name="Gym", amount=25, status="active", frequency="monthly", billing_day=14,
                 category="Fitness", note="Weekly visits"),
            dict(name="Trial", amount=5, status="one-time", frequency="monthly", review_after="2027-01-01"),
            dict(name="Orchard TV", amount=20, status="active", frequency="monthly", billing_day=5,
                 category="Entertainment", renewal_month="2027-06"),
            dict(name="Unknown", amount=8, status="active", frequency="monthly", note="Confirm payment"),
            dict(name="Personal", amount=12, status="excluded", frequency="annual"),
        ])
        db.execute("UPDATE services SET payment_id=? WHERE name='Gym'", (bank,))
        db.execute("UPDATE services SET payment_id='visa' WHERE name='Orchard TV'")
        db.execute("""UPDATE commitments SET effective_from='2027-03-01', estimated=0
                      WHERE id IN (SELECT commitment_id FROM services WHERE payment_id IS NOT NULL)""")
        db.execute("""UPDATE commitments SET first_due='2027-03-14'
                      WHERE id=(SELECT commitment_id FROM services WHERE name='Gym')""")
        db.execute("""INSERT INTO bills (id, name, position, commitment_id, funding_id, midmonth, included, carry)
                      SELECT 'service:' || id, name, 4, commitment_id, payment_id, 1, 1, 0
                      FROM services WHERE name='Gym'""")
        db.execute("""INSERT INTO bill_months (bill_id, month, amount_cents, remaining_cents, due)
                      SELECT id, '2027-03', 2500, 2500, '2027-03-14' FROM bills WHERE position=4""")
    return await read(client)


@pytest.mark.parametrize("due, expected", [
    pytest.param("", 1, id="preserve-undated-default"),
    pytest.param("2027-03-20", 0, id="use-supplied-date"),
])
async def test_statement_uses_legacy_midmonth_default_until_due_date(client, migrated_plan, due, expected):
    with finance_db.session(write=True) as db:
        db.execute("UPDATE bills SET midmonth=1 WHERE id='card'")
    bills = migrated_plan["plan"]["bills"]
    statement = bills["rows"][2]
    assert statement["awaitingStatement"] and statement["due"] == ""
    statement["due"] = due
    response = await change(client, migrated_plan, "bills", bills)
    assert response.status_code == 200
    assert response.json()["plan"]["bills"] == bills
    with finance_db.session() as db:
        assert db.execute("SELECT midmonth FROM bills WHERE id='card'").fetchone()[0] == expected


async def test_migrated_plan_saves_accounts_bills_and_services_without_replacing_history(client, migrated_plan):
    current = migrated_plan
    assert current["readOnlyReason"] is None
    plan = current["plan"]
    assert [row["id"] for row in plan["bills"]["rows"]] == ["rent", "web", "card"]
    assert [row["name"] for row in plan["services"]["rows"]] == ["Gym", "Orchard TV"]
    with finance_db.session() as db:
        original = finance_db.read_rules(db, "recurring")
        identities = [tuple(row) for row in db.execute(
            "SELECT id, commitment_id, legacy_position FROM services ORDER BY legacy_position"
        )]
        history = tuple(db.execute("SELECT * FROM bills WHERE id='past'").fetchone())

    plan["accounts"][0]["name"] = "Everyday"
    plan["bills"]["rows"][0]["amount"] = "1600.00"
    plan["services"]["rows"][0].update(amount="30.00", due="2027-03-15")
    plan["services"]["rows"][1]["amount"] = "21.00"
    for section in ("accounts", "bills", "services"):
        response = await change(client, current, section, plan[section])
        assert response.status_code == 200
        current = response.json()
        assert current["plan"][section] == plan[section]
    assert await read(client) == current
    with finance_db.session() as db:
        rules = finance_db.read_rules(db, "recurring")
        assert rules == [
            original[0], dict(original[1], amount=30, billing_day=15), original[2],
            dict(original[3], amount=21), original[4], original[5],
        ]
        assert [tuple(row) for row in db.execute(
            "SELECT id, commitment_id, legacy_position FROM services ORDER BY legacy_position"
        )] == identities
        assert tuple(db.execute("SELECT * FROM bills WHERE id='past'").fetchone()) == history
        assert db.execute("SELECT amount_cents FROM bill_months WHERE bill_id='past'").fetchone()[0] == 5400
        assert db.execute("SELECT name FROM plan_accounts WHERE id='bank:demo*0012'").fetchone()[0] == "Everyday"
        assert [tuple(row) for row in db.execute(
            "SELECT amount_cents, due_day FROM commitments JOIN services ON commitments.id=services.commitment_id "
            "WHERE payment_id IS NOT NULL ORDER BY legacy_position"
        )] == [(3000, 15), (2100, 5)]
        assert db.execute("SELECT commitment_id FROM bills WHERE position=4").fetchone()[0] == identities[1][1]
        assert db.execute("SELECT count(*) FROM commitments WHERE id LIKE 'service:%'").fetchone()[0] == 0


@pytest.mark.parametrize("identifier", ["new:bank", "new*bank"])
async def test_cannot_create_an_account_with_legacy_punctuation(client, established, identifier):
    accounts = deepcopy(established["plan"]["accounts"])
    accounts.append(dict(accounts[0], id=identifier, name="New"))
    response = await change(client, established, "accounts", accounts)
    assert response.status_code == 400
    assert response.json() == {"detail": "Choose a new ID for each new account."}
    assert await read(client) == established


async def test_service_edit_cannot_reuse_the_id_of_an_unassigned_register_entry(client, migrated_plan):
    services = deepcopy(migrated_plan["plan"]["services"])
    with finance_db.session() as db:
        key = db.execute("SELECT id FROM services WHERE name='Unknown'").fetchone()[0]
    services["rows"].append(dict(services["rows"][1], id=key, name="New"))
    response = await change(client, migrated_plan, "services", services)
    assert response.status_code == 400
    assert response.json() == {"detail": "Choose a new ID for each new service."}
    assert await read(client) == migrated_plan



@pytest.mark.parametrize("change_sql", [
    pytest.param("UPDATE bills SET exclude_from='2027-04' WHERE id='past'", id="future-exclusion"),
    pytest.param("UPDATE bills SET funding_id='bank:demo*0012' WHERE id='past'", id="funded-bill"),
    pytest.param("UPDATE commitments SET due_day=6 WHERE id=(SELECT commitment_id FROM services "
                 "WHERE name='Orchard TV')", id="card-billing-day-conflict"),
])
async def test_migrated_plan_with_unresolved_obligations_is_read_only(client, migrated_plan, change_sql):
    with finance_db.session(write=True) as db:
        db.execute(change_sql)
    current = await read(client)
    assert current["readOnlyReason"] == "This household lacks a complete editable plan."
    response = await change(client, current, "accounts", migrated_plan["plan"]["accounts"])
    assert response.status_code == 409
    assert response.json() == {"detail": current["readOnlyReason"]}
    assert await read(client) == current
