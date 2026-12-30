"""Update shared bill and service commitments without renumbering historical slots."""
from sqlalchemy import delete, insert, select, update
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

import finance_db
import plan_records
from database.models import Bill, BillMonth, Commitment, Service, StatementCard
from monthly import bill_indices
from .plan_draft import require


def save_bills(connection, records, section):
    """Keep existing positions for Monthly overrides, including legacy and imported slots."""
    saved = {row.id: row for row in connection.execute(select(Bill))}
    incoming = {row["id"]: row for row in records["bills"]}
    require(saved.keys() <= incoming.keys(), section, "Keep existing bills and their history.")
    positions = bill_indices(connection)
    position = max(positions, default=-1) + 1
    for key, row in incoming.items():
        prior = saved.get(key)
        if prior:
            require(prior.commitment_id == row["commitment_id"], section,
                    "Keep each bill's original type.")
            values = dict(name=row["name"], funding_id=row["funding_id"], midmonth=row["midmonth"])
            if any(getattr(prior, field) != value for field, value in values.items()):
                connection.execute(update(Bill).where(Bill.id == key).values(**values))
        else:
            connection.execute(insert(Bill).values(**dict(row, position=position)))
            position += 1

    month = records["month"]
    occurrences = {row["bill_id"]: row for row in records["bill_months"]}
    existing = {row.bill_id: row for row in connection.execute(select(BillMonth).where(BillMonth.month == month))}
    require(existing.keys() <= occurrences.keys(), section, "Keep existing monthly payments.")
    for key, row in occurrences.items():
        prior = existing.get(key)
        if prior and all(getattr(prior, field) == value for field, value in row.items()):
            continue
        statement = sqlite_insert(BillMonth).values(**row)
        connection.execute(statement.on_conflict_do_update(
            index_elements=["month", "bill_id"], set_=row,
        ))
    if section == "bills":
        connection.execute(delete(StatementCard))
        if records["statement_cards"]:
            connection.execute(insert(StatementCard), records["statement_cards"])


def validate_services(connection, records, section):
    """Reserve commitments for their original owner, including archived services."""
    services = {row.id: row for row in connection.execute(select(Service))}
    owners = {row.commitment_id: row.id for row in services.values()}
    incoming = {row["id"] for row in records["services"]}
    for row in records["services"]:
        key = row["id"]
        owner = owners.get(row["commitment_id"])
        require(owner is None or owner == key, section, "Keep each commitment with its original service.")
        require(key not in services or not services[key].archived, section,
                "Choose a new ID for each new service.")
    active = {key for key, row in services.items() if not row.archived}
    ids = plan_records.service_ids(connection)
    register = finance_db.read_rules(connection.connection.driver_connection, "recurring")
    old_rules = {ids[i]: rule for i, rule in enumerate(register)}
    require(all(old_rules[key]["status"] == "active" for key in active - incoming),
            section, "Keep services with a recorded status change.")
    return old_rules


def save_services(connection, records, costs, old_rules):
    """Preserve register metadata and update linked costs only once."""
    if old_rules:
        connection.execute(update(Service).where(Service.archived == 0).values(legacy_position=None, archived=1))
    rules = []
    for row in records["services"]:
        key = row["id"]
        cost = costs[row["commitment_id"]]
        rule = old_rules.get(key, dict(status="active", category="Services"))
        updated = dict(rule, id=key, name=row["name"], frequency=cost["frequency"], billing_day=cost["due_day"])
        if "amount" not in rule or round(rule["amount"] * 100) != cost["amount_cents"]:
            updated["amount"] = cost["amount_cents"] / 100
        rules.append(updated)
        if key in old_rules:
            connection.execute(update(Service).where(Service.id == key).values(**row, archived=0))
        else:
            connection.execute(insert(Service).values(**row))
    if rules != [dict(rule, id=key) for key, rule in old_rules.items()]:
        finance_db.write_rules(connection, "recurring", rules, sync_services=False)


def save_costs(connection, records, section):
    old_rules = validate_services(connection, records, section)
    costs = {row["id"]: row for row in records["commitments"]}
    stored = {row.id: row for row in connection.execute(select(Commitment))}
    for row in costs.values():
        prior = stored.get(row["id"])
        if prior and all(getattr(prior, field) == value for field, value in row.items()):
            continue
        statement = sqlite_insert(Commitment).values(**row)
        connection.execute(statement.on_conflict_do_update(index_elements=["id"], set_=row))
    save_bills(connection, records, section)
    save_services(connection, records, costs, old_rules)
