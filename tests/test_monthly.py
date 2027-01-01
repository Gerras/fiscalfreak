"""Check local plans and historical evidence against disposable household data."""
import json
from unittest.mock import patch

import pytest

import finance_db
from monthly import planner_inputs, planner_snapshot, statement_balance
from serve_dashboard import validate_plan
from settings import load_household


def test_legacy_profile_ignores_retired_connection_and_label_fields(example_profile):
    expected = load_household(example_profile)
    legacy = load_household(example_profile)
    legacy["googleSheets"] = {"documentId": "unused", "monthlyTabId": "unused"}
    legacy["monthly"].update(cashLabel="cash", reserveLabel="reserve")
    for bill in legacy["monthly"]["bills"]:
        bill["sheetLabel"] = "unused"
    example_profile.write_text(json.dumps(legacy), encoding="utf-8")

    assert load_household(example_profile) == expected


@pytest.mark.parametrize("count", [
    pytest.param(1, id="one-custom-mapping"),
    pytest.param(0, id="no-mappings"),
])
def test_profile_preserves_custom_bill_and_account_mappings(example_profile, count):
    profile = load_household(example_profile)
    profile["monthly"]["bills"] = profile["monthly"]["bills"][:count]
    profile["accounts"] = profile["accounts"][:count]
    example_profile.write_text(json.dumps(profile), encoding="utf-8")

    assert load_household(example_profile) == profile


def test_empty_and_local_plans_ignore_example_bills(migrated_db):
    with patch("settings.load_household", side_effect=AssertionError):
        with finance_db.transaction(write=True) as connection:
            assert planner_snapshot(connection)["names"] == []
            connection.exec_driver_sql("""
                INSERT INTO household (id, state, first_month, reserve_cents)
                    VALUES (1, 'established', '2027-03', 50000)
            """)
            connection.exec_driver_sql("INSERT INTO monthly_plans VALUES ('2027-03', 0)")
            connection.exec_driver_sql("INSERT INTO accounts VALUES ('wallet'), ('bank'), ('savings')")
            connection.exec_driver_sql("""
                INSERT INTO plan_accounts (id, spending)
                    VALUES ('wallet', 1), ('bank', 1), ('savings', 0)
            """)
            connection.exec_driver_sql("""
                INSERT INTO account_balances VALUES
                    ('wallet', '2027-03-09', 'opening', 1000),
                    ('bank', '2027-03-10', 'opening', 299000),
                    ('savings', '2027-03-10', 'opening', 120000)
            """)
            connection.exec_driver_sql("""
                INSERT INTO contributions (id, name, source_id, due, amount_cents, remaining_cents)
                    VALUES ('transfer', 'Savings', 'bank', '2027-03-20', 20000, 15000)
            """)

        with finance_db.transaction() as connection:
            snapshot = planner_snapshot(connection)
            plans = finance_db.read_plans(connection.connection.driver_connection)

    assert snapshot["names"] == []
    assert snapshot["firstMonth"] == "2027-03"
    assert snapshot["reserve"] == 50000
    assert snapshot["balances"] == {"2027-03-10": 300000}
    assert snapshot["contributions"]["2027-03"][0]["remaining"] == 15000
    assert plans == {"2027-03": {"revision": 0, "plan": {}}}


def test_completed_legacy_plan_keeps_history_and_projects_active_obligations(migrated_db):
    imported = dict(
        asOf="2027-02-28", cash=25000, reserve=500, remaining=[0, 300, None],
        history={"2027-01": [1000, 400, 750, 2150], "2027-02": [1000, 400, None, 1400]},
    )
    with finance_db.transaction(write=True) as connection:
        connection.exec_driver_sql("""
            INSERT INTO household (id, state, first_month, reserve_cents)
                VALUES (1, 'established', '2027-03', 2000)
        """)
        connection.exec_driver_sql("INSERT INTO accounts VALUES ('wallet'), ('card')")
        connection.exec_driver_sql("INSERT INTO plan_accounts (id, spending) VALUES ('wallet', 1)")
        connection.exec_driver_sql("""
            INSERT INTO account_balances VALUES
                ('wallet', '2027-02-27', 'legacy-bank', 24500),
                ('wallet', '2027-03-01', 'opening', 31000)
        """)
        connection.exec_driver_sql("""
            INSERT INTO commitments (id, frequency, amount_cents, effective_from, due_day, first_due)
                VALUES ('rent', 'monthly', 1000, '2027-03-01', 12, '2027-03-12'),
                       ('service:tv', 'monthly', 400, '2027-03-01', 25, '2027-03-25')
        """)
        connection.exec_driver_sql("""
            INSERT INTO bills (id, position, legacy_index, name, funding_id, commitment_id, exclude_from)
                VALUES ('rent', 0, 0, 'Rent', 'wallet', 'rent', '2027-03'),
                       ('old', 1, 1, 'Old TV', NULL, NULL, '2027-03'),
                       ('card', 2, 2, 'Visa', 'wallet', NULL, '2027-02'),
                       ('service:tv', 3, NULL, 'TV', 'wallet', 'service:tv', NULL)
        """)
        connection.exec_driver_sql("INSERT INTO statement_cards VALUES ('card', 'card')")
        connection.exec_driver_sql("""
            INSERT INTO bill_months VALUES ('2027-03', 'rent', 1000, 0, '2027-03-12', 0),
                                           ('2027-03', 'service:tv', 400, 200, '2027-03-25', 0)
        """)
        connection.exec_driver_sql("INSERT INTO monthly_payments VALUES (1, '2027-01', 'Confirmed')")
        finance_db.write_monthly(connection.connection.driver_connection, imported)

    with finance_db.transaction() as connection:
        snapshot = planner_snapshot(connection)

    assert snapshot["firstMonth"] == "2027-01"
    assert snapshot["initialMonth"] == "2027-03"
    assert snapshot["history"] == imported["history"]
    assert snapshot["remaining"] == imported["remaining"]
    assert snapshot["cash"] == 25000
    assert snapshot["balances"] == {"2027-02-27": 24500, "2027-03-01": 31000}
    assert snapshot["paidThrough"] == "2027-01"
    rent, old, card, tv = snapshot["billDefaults"]
    assert [bill["index"] for bill in (rent, old, card, tv)] == [0, 1, 2, 3]
    assert old["historicalOnly"] and not rent.get("historicalOnly") and not card.get("historicalOnly")
    assert card["card"]
    assert rent["schedule"]["frequency"] == tv["schedule"]["frequency"] == "monthly"
    assert tv["activeFrom"] == "2027-03"
    assert snapshot["billMonths"]["2027-03"][0]["remaining"] == 0
    assert snapshot["billMonths"]["2027-03"][3]["remaining"] == 200


def test_imported_slots_and_overrides_keep_their_original_indices(migrated_db):
    snapshot = dict(
        asOf="2027-02-10", cash=25000, reserve=0, remaining=[None, 0],
        history={"2027-01": [320, None, 320], "2027-02": [500, 0, 490]},
    )
    with finance_db.transaction(write=True) as connection:
        connection.exec_driver_sql("""
            INSERT INTO bills (id, position, legacy_index, name, midmonth, included, carry)
                VALUES ('a', 1, 0, 'First', 1, 1, 0), ('b', 0, 1, 'Second', 0, 1, 1)
        """)
        connection.exec_driver_sql("INSERT INTO monthly_payments VALUES (1, '2027-01', 'Confirmed')")
        db = connection.connection.driver_connection
        finance_db.write_monthly(db, snapshot)
        finance_db.write_plan(db, "2027-01", 2, {"remaining-0": 100})

    with finance_db.transaction() as connection:
        result = planner_snapshot(connection)
        plans = finance_db.read_plans(connection.connection.driver_connection)

    assert result["names"] == ["Second", "First"]
    assert [row["index"] for row in result["billDefaults"]] == [1, 0]
    assert result["paidThrough"] == "2027-01"
    assert result["history"] == snapshot["history"]
    assert result["remaining"] == snapshot["remaining"]
    assert plans["2027-01"]["plan"] == {"remaining-0": 100}


@pytest.mark.parametrize("details", [
    pytest.param("Payment Due Date Jan 15, 2027 Minimum Payment $10.00", id="minimum-only"),
    pytest.param("Payment Due Date Jan 15, 2027 New Balance $200.00 CR", id="credit-balance"),
    pytest.param("New Balance $200.00", id="missing-due-date"),
])
def test_statement_requires_due_date_and_full_balance(details):
    accounts = [dict(provider="scotia-visa", last_four="1234", card="Shared")]
    text = f"Scotia Momentum Visa Infinite XXXX 1234 {details}"
    assert statement_balance(text, accounts) is None


def test_statement_uses_full_balance_instead_of_minimum_payment():
    accounts = [dict(provider="scotia-visa", last_four="1234", card="Shared")]
    text = (
        "Scotia Momentum Visa Infinite XXXX 1234 Payment Due Date Jan 15, 2027 "
        "Total Minimum Payment $10.00 New Balance = $1,230.42"
    )
    assert statement_balance(text, accounts) == dict(card="Shared", due="2027-01-15", amount=123042)


def test_imports_use_saved_account_mapping_and_keep_archived_evidence(migrated_db, tmp_path):
    with finance_db.transaction(write=True) as connection:
        connection.exec_driver_sql("INSERT INTO accounts VALUES ('bank'), ('card')")
        connection.exec_driver_sql("""
            INSERT INTO plan_accounts (id, provider, last_four)
                VALUES ('bank', 'scotia-bank', '2468'), ('card', 'bmo', '4567')
        """)
        connection.exec_driver_sql("""
            INSERT INTO bills (id, position, name) VALUES ('card-bill', 0, 'Joint card')
        """)
        connection.exec_driver_sql("INSERT INTO statement_cards VALUES ('card', 'card-bill')")
        connection.exec_driver_sql("""
            INSERT INTO statements (source, card, due, amount_cents)
            VALUES ('old.pdf', 'Joint card', '2027-01-15', 2000)
        """)
        connection.exec_driver_sql("INSERT INTO balances VALUES ('2027-01-03', 1000)")

    bank = tmp_path / "new-accounts"
    bank.mkdir()
    (bank / "Ultimate_Package_2468_test.csv").write_text("Date,Balance\n2027-02-10,20.00\n")
    statements = tmp_path / "statements"
    statements.mkdir()
    (statements / "test.pdf").touch()
    with patch("pypdf.PdfReader") as pdf:
        pdf.return_value.is_encrypted = False
        pdf.return_value.pages[0].extract_text.return_value = (
            "BMO Mastercard XXXX 4567 Payment Due Date Feb 15, 2027 New Balance $30.00"
        )
        with finance_db.transaction(write=True) as connection:
            snapshot = planner_inputs(tmp_path, connection, refresh=True)

    with finance_db.transaction() as connection:
        assert planner_snapshot(connection) == snapshot
        assert connection.exec_driver_sql(
            "SELECT bill_id FROM statements WHERE source='test.pdf'"
        ).scalar() == "card-bill"
    assert snapshot["balances"] == {"2027-01-03": 1000, "2027-02-10": 2000}
    assert snapshot["statements"] == [
        dict(card="Joint card", due="2027-01-15", amount=2000),
        dict(card="Joint card", due="2027-02-15", amount=3000, billIndex=0),
    ]


def test_local_overrides_allow_sparse_bill_indices():
    validate_plan({"cash": -125, "remaining-11": 0, "midmonth-0": True}, bill_indices={0, 11})


@pytest.mark.parametrize("invalid, message", [
    pytest.param({"cash": True}, "Invalid amount", id="boolean-cash"),
    pytest.param({"amount-3": -1}, "Invalid amount", id="negative-amount"),
    pytest.param({"remaining-9": 1}, "Unknown bill", id="missing-bill"),
    pytest.param({"carry-1": 1}, "Invalid bill setting", id="integer-flag"),
    pytest.param({"remaining-01": 2}, "Unknown bill", id="leading-zero"),
    pytest.param({"include--1": True}, "Unknown bill", id="negative-index"),
])
def test_invalid_local_overrides_are_rejected(invalid, message):
    with pytest.raises(ValueError, match=message):
        validate_plan(invalid, bill_indices={0, 1, 3})
