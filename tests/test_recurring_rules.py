"""Verify recurring service identity and rollback at the persistence boundary."""
import pytest

import finance_db
import plan_records


@pytest.fixture
def subscriptions(household_db):
    rules = [
        dict(name=name, amount=10, frequency="monthly", status="active", category="Other")
        for name in ("Service A", "Service B")
    ]
    with finance_db.transaction(write=True) as connection:
        finance_db.write_rules(connection, "recurring", rules)
    with finance_db.transaction() as connection:
        ids = plan_records.service_ids(connection)
    return [dict(rule, id=ids[position]) for position, rule in enumerate(rules)]


@pytest.mark.parametrize("invalid_id, error", [
    pytest.param("duplicate", "Unknown or duplicate recurring ID", id="duplicate"),
    pytest.param("unknown", "Unknown or duplicate recurring ID", id="unknown"),
    pytest.param(None, "Invalid recurring ID", id="explicit-null"),
])
def test_invalid_recurring_id_rolls_back_entire_edit(household_db, subscriptions, invalid_id, error):
    first, second = subscriptions
    if invalid_id == "duplicate":
        invalid_id = first["id"]
    edit = [dict(first, amount=11), dict(second, name="New", id=invalid_id)]
    original = household_db.read_bytes()

    with pytest.raises(ValueError, match=error):
        with finance_db.transaction(write=True) as connection:
            finance_db.write_rules(connection, "recurring", edit)

    assert household_db.read_bytes() == original
    with finance_db.transaction() as connection:
        assert plan_records.service_ids(connection) == {0: first["id"], 1: second["id"]}
        db = connection.connection.driver_connection
        assert finance_db.read_rules(db, "recurring") == [
            {key: value for key, value in rule.items() if key != "id"} for rule in subscriptions
        ]
        assert db.execute("SELECT revision FROM rule_revisions WHERE name='recurring'").fetchone()[0] == 2


def test_recurring_ids_survive_rename_and_reorder(subscriptions):
    with finance_db.session() as db:
        commitments = dict(db.execute("SELECT id, commitment_id FROM services"))

    subscriptions.reverse()
    subscriptions[0].update(name="Renamed", amount=11)
    with finance_db.transaction(write=True) as connection:
        finance_db.write_rules(connection, "recurring", subscriptions)

    with finance_db.session() as db:
        services = db.execute("SELECT id, name FROM services ORDER BY legacy_position")
        assert [tuple(row) for row in services] == [(row["id"], row["name"]) for row in subscriptions]
        assert dict(db.execute("SELECT id, commitment_id FROM services")) == commitments
        amount = db.execute(
            "SELECT amount_cents FROM commitments WHERE id=?", (commitments[subscriptions[0]["id"]],)
        ).fetchone()[0]
        assert amount == 1100
        assert "id" not in finance_db.read_rules(db, "recurring")[0]


def test_omitted_recurring_id_archives_old_service_and_creates_new_one(subscriptions):
    first, second = subscriptions
    removed_id = second.pop("id")
    with finance_db.transaction(write=True) as connection:
        finance_db.write_rules(connection, "recurring", subscriptions)

    with finance_db.transaction() as connection:
        ids = plan_records.service_ids(connection)
        assert ids[0] == first["id"]
        assert ids[1] != removed_id
        db = connection.connection.driver_connection
        assert db.execute("SELECT count(*) FROM services").fetchone()[0] == 3
        archived = db.execute("SELECT id FROM services WHERE archived=1").fetchall()
        assert [row[0] for row in archived] == [removed_id]
