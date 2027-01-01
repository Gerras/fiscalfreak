"""Update shared bill and service commitments without renumbering historical slots."""
from sqlalchemy import delete, insert, select, update
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

import finance_db
import plan_records
from database.models import Bill, BillMonth, Commitment, Service, StatementCard
from monthly import bill_indices, historical_only
from .plan_draft import require


def save_bills(connection, records, section):
    """Keep existing positions for Monthly overrides, including legacy and imported slots."""
    saved = {row.id: row for row in connection.execute(select(Bill))}
    incoming = {row["id"]: row for row in records["bills"]}
    occurrences = {row["bill_id"]: row for row in records["bill_months"]}
    month = records["month"]
    cards = set(connection.scalars(select(StatementCard.bill_id)))
    history = {key for key, row in saved.items() if historical_only(row, month, key in cards)}
    require(not history.intersection(incoming) and saved.keys() - history <= incoming.keys(),
            section, "Keep existing bills and their history.")
    positions = bill_indices(connection)
    position = max(positions, default=-1) + 1
    for key, row in incoming.items():
        prior = saved.get(key)
        if prior:
            require(prior.commitment_id == row["commitment_id"], section,
                    "Keep each bill's original type.")
            values = dict(name=row["name"], funding_id=row["funding_id"])
            occurrence = occurrences.get(key)
            # A statement without a due date still uses the household's saved payment window.
            if not (occurrence and occurrence["awaiting_statement"] and not occurrence["due"]):
                values["midmonth"] = row["midmonth"]
            if any(getattr(prior, field) != value for field, value in values.items()):
                connection.execute(update(Bill).where(Bill.id == key).values(**values))
        else:
            connection.execute(insert(Bill).values(**dict(row, position=position)))
            position += 1

    existing = {row.bill_id: row for row in connection.execute(select(BillMonth).where(BillMonth.month == month))}
    require(existing.keys() - history <= occurrences.keys(), section, "Keep existing monthly payments.")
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


def service_register(connection):
    """Pair the complete register with its stable IDs, including entries outside Settings."""
    services = connection.execute(select(Service).where(
        Service.archived == 0
    ).order_by(Service.legacy_position)).all()
    rules = finance_db.read_rules(connection.connection.driver_connection, "recurring")
    if len(services) != len(rules):
        raise ValueError("Incomplete recurring register")
    register = {}
    for index, (row, rule) in enumerate(zip(services, rules)):
        if row.legacy_position != index or row.name != rule["name"]:
            raise ValueError("Recurring service does not match the register")
        register[row.id] = (row, rule)
    return register


def editable_service(service, rule):
    return rule["status"] == "active" and service.payment_id is not None


def validate_services(connection, records, section, register):
    """Reserve commitments for their original owner, including archived services."""
    services = {row.id: row for row in connection.execute(select(Service))}
    owners = {row.commitment_id: row.id for row in services.values()}
    for row in records["services"]:
        key = row["id"]
        owner = owners.get(row["commitment_id"])
        require(owner is None or owner == key, section, "Keep each commitment with its original service.")
        require(key not in services or (key in register and editable_service(*register[key])), section,
                "Choose a new ID for each new service.")


def save_services(connection, records, costs, register, stored):
    """Keep hidden entries in place and preserve the original register metadata."""
    incoming = iter(records["services"])
    entries = []
    for service, rule in register.values():
        if not editable_service(service, rule):
            entries.append((service.id, rule, None))
            continue
        row = next(incoming, None)
        if row:
            entries.append((row["id"], None, row))
    entries.extend((row["id"], None, row) for row in incoming)

    positions = {key: index for index, (key, _, _) in enumerate(entries)}
    moved = {key for key, (row, _) in register.items() if positions.get(key) != row.legacy_position}
    if moved:
        connection.execute(update(Service).where(Service.id.in_(moved)).values(legacy_position=None))
    removed = register.keys() - positions.keys()
    if removed:
        connection.execute(update(Service).where(Service.id.in_(removed)).values(archived=1))

    rules = []
    for key, rule, row in entries:
        if row is None:
            if key in moved:
                connection.execute(update(Service).where(Service.id == key).values(legacy_position=positions[key]))
            rules.append(rule)
            continue
        cost = costs[row["commitment_id"]]
        prior, rule = register.get(key, (None, dict(status="active", category="Services")))
        updated = dict(rule, name=row["name"], frequency=cost["frequency"])
        if prior is None or stored[prior.commitment_id].due_day != cost["due_day"]:
            updated["billing_day"] = cost["due_day"]
        if prior is None or round(rule["amount"] * 100) != cost["amount_cents"]:
            updated["amount"] = cost["amount_cents"] / 100
        rules.append(updated)
        row["legacy_position"] = positions[key]
        if prior is None:
            connection.execute(insert(Service).values(**row))
        elif any(getattr(prior, field) != value for field, value in row.items()):
            connection.execute(update(Service).where(Service.id == key).values(**row))
    if rules != [rule for _, rule in register.values()]:
        finance_db.write_rules(connection, "recurring", rules, sync_services=False)


def save_costs(connection, records, section):
    register = service_register(connection)
    validate_services(connection, records, section, register)
    stored = {row.id: row for row in connection.execute(select(Commitment))}
    plan_records.restore_service_commitments(records, {key: row for key, (row, _) in register.items()}, stored)
    costs = {row["id"]: row for row in records["commitments"]}
    for row in costs.values():
        prior = stored.get(row["id"])
        if prior and all(getattr(prior, field) == value for field, value in row.items()):
            continue
        statement = sqlite_insert(Commitment).values(**row)
        connection.execute(statement.on_conflict_do_update(index_elements=["id"], set_=row))
    save_bills(connection, records, section)
    save_services(connection, records, costs, register, stored)
