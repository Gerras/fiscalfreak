"""Shared financial records. Legacy snapshots and overrides retain their original keys."""
import json
from uuid import uuid4

from sqlalchemy import insert, literal, select, update
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from database.models import (
    AccountBalance, Bill, Commitment, Household, PlanAccount, Service, StatementCard,
    Savings, accounts, balances, recurring, savings_entries,
)
import settings


def sync_opening_savings(connection, accounts, balances):
    """Seed the dashboard in the finish transaction, preserving independently edited savings."""
    opening = {row["account_id"]: row["amount_cents"] for row in balances}
    entries = [
        dict(group_name="accounts", name=row["name"], amount_cents=opening[row["id"]])
        for row in accounts if row["kind"] == "savings" and row["id"] in opening
    ]
    if not entries:
        return
    initialized = connection.execute(
        update(Savings).where(Savings.id == 1, Savings.revision == 0).values(revision=1)
    )
    if initialized.rowcount:
        connection.execute(insert(savings_entries), [
            dict(row, position=index) for index, row in enumerate(entries)
        ])


def service_ids(connection):
    """Return the stable IDs used by recurring exports, keyed by register position."""
    return dict(connection.execute(
        select(Service.legacy_position, Service.id).where(Service.legacy_position.is_not(None))
    ).all())


def restore_service_commitments(records, stored_services, stored_costs):
    """Keep existing direct service IDs and billing days that card drafts cannot express."""
    costs = {row["id"]: row for row in records["commitments"]}
    restored = {}
    for row in records["services"]:
        key = row["id"]
        prior = stored_services.get(key)
        generated = f"service:{key}"
        if not prior or row["commitment_id"] != generated:
            continue
        if prior.commitment_id != generated and prior.commitment_id in costs:
            continue
        saved = stored_costs[prior.commitment_id]
        cost = costs[generated]
        if cost["first_due"] is None:
            cost["due_day"] = saved.due_day
        cost["id"] = row["commitment_id"] = saved.id
        restored[generated] = saved.id
    for bill in records["bills"]:
        if bill["commitment_id"] in restored:
            bill["commitment_id"] = restored[bill["commitment_id"]]


def sync_services(connection, ids):
    """Archive removed services and retain commitments only for explicit, active IDs."""
    connection.execute(update(Household).where(Household.state == "established").values(
        plan_revision=Household.plan_revision + 1,
    ))
    active = dict(connection.execute(
        select(Service.id, Service.commitment_id).where(Service.legacy_position.is_not(None))
    ).all())
    # Clear unique positions before assigning the new order.
    connection.execute(update(Service).where(Service.legacy_position.is_not(None)).values(
        legacy_position=None, archived=1,
    ))
    for row in connection.execute(select(recurring).order_by(recurring.c.position)):
        service = ids.get(row.position)
        values = dict(amount_cents=row.amount_cents, frequency=row.frequency, due_day=row.billing_day)
        if service is None:
            commitment = uuid4().hex
            connection.execute(insert(Commitment).values(id=commitment, **values))
            connection.execute(insert(Service).values(
                id=uuid4().hex, commitment_id=commitment, name=row.name, legacy_position=row.position,
            ))
        else:
            commitment = active.pop(service, None)
            if commitment is None:
                raise ValueError("Unknown or duplicate recurring ID")
            connection.execute(update(Service).where(Service.id == service).values(
                name=row.name, legacy_position=row.position, archived=0,
            ))
            connection.execute(update(Commitment).where(Commitment.id == commitment).values(**values))


def initialize(connection, *, established, demo):
    """Import the active mapping once. The example also appears in older portable backups."""
    if demo:
        connection.execute(insert(Household).values(id=1, state="demo"))
        return
    profile = settings.load_household()
    example = json.loads(settings.EXAMPLE_PATH.read_text(encoding="utf-8-sig"))
    if profile == example and not established:
        return
    first_month = None if profile == example else profile["monthly"]["firstMonth"]
    connection.execute(insert(Household).values(id=1, state="established", first_month=first_month))
    if profile != example:
        import_profile(connection, profile)
    # Retain ledger accounts absent from the profile without guessing their providers.
    connection.execute(sqlite_insert(PlanAccount).on_conflict_do_nothing().from_select(
        ["id"], select(accounts.c.id).where(accounts.c.id.is_not(None))
    ))


def import_profile(connection, profile):
    """Keep the original bill index for legacy history and override keys."""
    bill_ids = []
    for index, bill in enumerate(profile["monthly"]["bills"]):
        bill_ids.append(uuid4().hex)
        connection.execute(insert(Bill).values(
            id=bill_ids[index], position=index, legacy_index=index, name=bill["name"],
            midmonth=bill["midmonth"], included=bill["include"], carry=bill["carry"],
            exclude_from=bill.get("excludeFrom"),
        ))

    banks = []
    for position, account in enumerate(profile["accounts"]):
        identifier = account["id"]
        connection.execute(sqlite_insert(accounts).values(id=identifier).on_conflict_do_nothing())
        connection.execute(insert(PlanAccount).values(
            id=identifier, position=position, provider=account["provider"], last_four=account["lastFour"],
        ))
        if account["provider"] == "scotia-bank":
            banks.append(identifier)
        elif account.get("billIndex") is not None:
            connection.execute(insert(StatementCard).values(
                account_id=identifier, bill_id=bill_ids[account["billIndex"]],
            ))
    if len(banks) == 1:
        dated = select(literal(banks[0]), balances.c.date, literal("legacy-bank"), balances.c.amount_cents)
        connection.execute(insert(AccountBalance).from_select(
            ["account_id", "as_of", "source", "amount_cents"],
            dated.where(balances.c.date.is_not(None), balances.c.amount_cents.is_not(None)),
        ))
