"""Exercise one-time completion against migrated, fictional records."""
import pytest

import finance_db
import plan_records
from backend.schemas import OnboardingDraft
from backend.settings_plan import read_settings
from monthly import planner_snapshot
from scripts.complete_legacy_plan import complete_legacy_plan
from test_onboarding_finish import maple


@pytest.fixture
def legacy(migrated_db):
    draft = maple()
    bank, card, _ = draft["accounts"]
    bank.update(id="bank:***0012", provider="scotia-bank")
    card.update(provider="scotia-visa")
    draft["accounts"].insert(2, dict(card, id="travel", provider="bmo", lastFour="0987"))
    draft["income"]["rows"][0]["accountId"] = bank["id"]
    draft["savings"]["rows"][0]["sourceId"] = bank["id"]
    rent, _, statement = draft["bills"]["rows"]
    rent.update(fundingId=bank["id"])
    statement.update(fundingId=bank["id"], cardIds=["visa", "travel"])
    draft["bills"]["rows"] = [rent, statement]
    rules = [
        dict(name="Orchard TV", amount=20, billing_day=9, status="active"),
        dict(name="Travel club", amount=12, status="cancelled", note="Closed", review_after="2027-02-15"),
        dict(name="Gym", amount=25, billing_day=14, status="active"),
        dict(name="Unknown payment", amount=8, status="active"),
    ]
    with finance_db.transaction(write=True) as connection:
        db = connection.connection.driver_connection
        db.execute("INSERT INTO household (id, state, first_month) VALUES (1, 'established', '2027-01')")
        plan_records.import_profile(connection, dict(
            accounts=[dict(row, billIndex=2 if row["id"] == "visa" else None)
                      for row in draft["accounts"][:-1]],
            monthly=dict(bills=[
                dict(name="Rent", midmonth=False, include=True, carry=True),
                dict(name="Old bill", midmonth=True, include=False, carry=False, excludeFrom="2027-03"),
                dict(name="Visa statement", midmonth=False, include=True, carry=False),
            ]),
        ))
        rent["id"], _, statement["id"] = [row[0] for row in db.execute("SELECT id FROM bills ORDER BY position")]
        finance_db.write_rules(connection, "recurring", [
            dict(rule, category="Services", frequency="monthly") for rule in rules
        ])
        finance_db.write_rules(connection, "merchants", [dict(pattern="Bakery", category="Groceries")])
        finance_db.save_report_options(db, finance_db.ReportOptions(cycle_day=17))
        finance_db.write_monthly(db, dict(
            asOf="2027-02-10", cash=25000, reserve=0, remaining=[0, 0, None],
            history={"2027-02": [150000, 900, None, 150900]},
        ))
        finance_db.write_plan(db, "2027-02", 3, {"amount-1": 900})
        finance_db.write_plan(db, None, 4, {"accounts": [], "allocations": [dict(name="Trip", amount=200)]})
        db.execute("INSERT INTO account_balances VALUES (?, '2027-02-10', 'legacy-bank', 25000)", (bank["id"],))
        ids = plan_records.service_ids(connection)
        tv = draft["services"]["rows"][1]
        tv.update(id=ids[0])
        gym = dict(tv, id=ids[2], name="Gym", paymentId=bank["id"], amount="25",
                   due="2027-03-14", remaining="0")
        draft["services"]["rows"] = [tv, gym]
    return OnboardingDraft.model_validate(draft)


def test_completion_preserves_history_and_links_existing_commitments(legacy):
    with finance_db.transaction(write=True) as connection:
        db = connection.connection.driver_connection
        register = finance_db.read_rules(db, "recurring")
        merchants = finance_db.read_rules(db, "merchants")
        savings = finance_db.read_savings(db)
        snapshot = finance_db.read_monthly(db)
        costs = dict(db.execute("SELECT id, commitment_id FROM services").fetchall())
        saved = complete_legacy_plan(connection, legacy, 1)

    with finance_db.transaction() as connection:
        db = connection.connection.driver_connection
        assert read_settings(connection) == saved
        assert saved.revision == 2
        assert saved.readOnlyReason is None
        assert saved.plan.household.firstMonth == "2027-03"
        assert saved.overrides["2027-02"].revision == 4
        assert saved.overrides["2027-02"].plan == {"amount-1": 900}
        assert finance_db.read_rules(db, "recurring") == register
        assert finance_db.read_rules(db, "merchants") == merchants
        assert finance_db.read_savings(db) == savings
        assert finance_db.read_monthly(db) == snapshot
        monthly = planner_snapshot(connection)
        assert monthly["firstMonth"] == "2027-02"
        assert monthly["initialMonth"] == "2027-03"
        assert monthly["billDefaults"][1]["historicalOnly"]
        assert monthly["billDefaults"][3]["activeFrom"] == "2027-03"
        assert [tuple(row) for row in db.execute(
            "SELECT id, position, spending FROM plan_accounts ORDER BY position"
        )] == [("bank:***0012", 0, 1), ("visa", 1, 0), ("travel", 2, 0), ("save", 3, 0)]
        assert [tuple(row) for row in db.execute(
            "SELECT source, amount_cents FROM account_balances WHERE account_id = 'bank:***0012' ORDER BY as_of"
        )] == [("legacy-bank", 25000), ("opening", 300000)]
        assert db.execute("SELECT amount_cents FROM income").fetchone()[0] == 250000
        assert db.execute("SELECT remaining_cents FROM contributions").fetchone()[0] == 20000
        assert db.execute("SELECT reserve_cents FROM household").fetchone()[0] == 50000
        assert dict(db.execute("SELECT id, commitment_id FROM services").fetchall()) == costs
        assert [tuple(row) for row in db.execute("""
            SELECT payment_id, due_day FROM services JOIN commitments ON commitments.id = commitment_id
            ORDER BY legacy_position
        """)] == [("visa", 9), (None, None), ("bank:***0012", 14), (None, None)]
        gym = legacy.services.rows[1].id
        assert [tuple(row) for row in db.execute("""
            SELECT name, position, legacy_index, midmonth, included, carry, commitment_id
            FROM bills ORDER BY position
        """)] == [
            ("Rent", 0, 0, 0, 1, 1, f"bill:{legacy.bills.rows[0].id}"),
            ("Old bill", 1, 1, 1, 0, 0, None),
            ("Visa statement", 2, 2, 0, 1, 0, None),
            ("Gym", 3, None, 1, 1, 0, costs[gym]),
        ]
        assert saved.plan.bills.rows[1].cardIds == ["travel", "visa"]
        assert [row.name for row in saved.plan.services.rows] == ["Orchard TV", "Gym"]
        assert [tuple(row) for row in db.execute("""
            SELECT bill_id, amount_cents, remaining_cents, awaiting_statement
            FROM bill_months JOIN bills ON bills.id = bill_id WHERE month = '2027-03' ORDER BY position
        """)] == [
            (legacy.bills.rows[0].id, 150000, 150000, 0),
            (legacy.bills.rows[1].id, None, None, 1),
            (f"service:{gym}", 2500, 0, 0),
        ]


def test_failed_completion_rolls_back_even_if_caller_catches_error(legacy):
    legacy.services.rows[1].amount = "26"
    with finance_db.transaction(write=True) as connection:
        with pytest.raises(ValueError, match="recurring amounts"):
            complete_legacy_plan(connection, legacy, 1)
    with finance_db.transaction() as connection:
        db = connection.connection.driver_connection
        assert tuple(db.execute("SELECT first_month, plan_revision, reserve_cents FROM household").fetchone()) == (
            "2027-01", 1, None,
        )
        assert db.execute("SELECT count(*) FROM plan_accounts WHERE kind IS NOT NULL").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM plan_accounts").fetchone()[0] == 3
        assert db.execute("SELECT count(*) FROM commitments WHERE effective_from IS NOT NULL").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM commitments").fetchone()[0] == 4
        assert db.execute("SELECT count(*) FROM bill_months").fetchone()[0] == 0


def test_stale_revision_leaves_legacy_plan_incomplete(legacy):
    with finance_db.transaction(write=True) as connection:
        with pytest.raises(ValueError, match="revision has changed"):
            complete_legacy_plan(connection, legacy, 0)
    with finance_db.transaction() as connection:
        assert read_settings(connection).readOnlyReason
