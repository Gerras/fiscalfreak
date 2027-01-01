"""Complete a migrated household from a reviewed draft in the caller's write transaction."""
from sqlalchemy import insert, select, update
from sqlalchemy.engine import Connection

import finance_db
import plan_records
from backend.plan_draft import prepare_plan
from backend.schemas import OnboardingDraft, SettingsPlan
from backend.settings_costs import editable_service, service_register
from backend.settings_plan import read_settings
from database.models import (
    AccountBalance, Bill, BillMonth, Commitment, Contribution, Household, Income, MonthlyPlan,
    PlanAccount, Service, StatementCard, accounts,
)
from monthly import bill_indices, historical_only


def _complete_accounts(connection, draft, records):
    """Fill metadata in place, preserving import mappings and all dated bank balances."""
    existing = connection.execute(select(PlanAccount).order_by(PlanAccount.position)).all()
    if [row.id for row in existing] != [row.id for row in draft.accounts[:len(existing)]]:
        raise ValueError("Keep the original account IDs and order.")
    if connection.scalar(select(AccountBalance.account_id).where(AccountBalance.source == "opening").limit(1)):
        raise ValueError("Opening balances already exist.")
    for account, values in zip(existing, records["accounts"]):
        if (account.archived or account.kind or account.name or account.spending is not None
                or account.institution or account.closing_day or account.due_day
                or account.provider != values["provider"]
                or account.last_four != values["last_four"]):
            raise ValueError("Expected unconfigured accounts with the original import mappings.")
        changes = {key: value for key, value in values.items() if key not in ("id", "position")}
        connection.execute(update(PlanAccount).where(PlanAccount.id == account.id).values(**changes))
    position = max((row.position for row in existing if row.position is not None), default=-1) + 1
    for row, values in zip(draft.accounts[len(existing):], records["accounts"][len(existing):]):
        if not row.has_new_id() or row.kind != "savings" or row.spending or row.provider:
            raise ValueError("Append only new savings accounts outside spending cash.")
        connection.execute(insert(accounts).values(id=row.id))
        connection.execute(insert(PlanAccount).values(**dict(values, position=position)))
        position += 1


def _complete_services(connection, records):
    """Attach payments only to active register entries with a known funding account."""
    register = service_register(connection)
    services = {key: row for key, (row, _) in register.items()}
    costs = {row.id: row for row in connection.execute(select(Commitment))}
    selected = {row["id"]: row for row in records["services"]}
    if not selected.keys() <= services.keys():
        raise ValueError("Use existing service IDs.")
    for service, rule in register.values():
        payment = selected.get(service.id)
        if not payment:
            if editable_service(service, rule):
                raise ValueError("Keep existing service payments.")
            continue
        cost = costs[service.commitment_id]
        if (rule["status"] != "active" or payment["name"] != service.name
                or payment["commitment_id"] != f"service:{service.id}"
                or (service.payment_id and service.payment_id != payment["payment_id"])
                or cost.effective_from or cost.first_due or cost.second_day or cost.estimated is not None):
            raise ValueError("Use active, unscheduled services with their original payment links.")

    plan_records.restore_service_commitments(records, services, costs)
    for values in records["commitments"]:
        if values["id"].startswith("bill:"):
            connection.execute(insert(Commitment).values(**values))
            continue
        cost = costs[values["id"]]
        if (values["amount_cents"] != cost.amount_cents or values["frequency"] != cost.frequency
                or cost.due_day is not None and values["due_day"] != cost.due_day):
            raise ValueError("Keep recurring amounts, frequencies and recorded billing days.")
        connection.execute(update(Commitment).where(Commitment.id == cost.id).values(
            effective_from=values["effective_from"], first_due=values["first_due"],
            due_day=values["due_day"], estimated=values["estimated"],
        ))
    for payment in selected.values():
        connection.execute(update(Service).where(Service.id == payment["id"]).values(
            payment_id=payment["payment_id"],
        ))


def _complete_bills(connection, records):
    """Keep legacy positions and flags, appending new obligations beyond every historical slot."""
    bills = {row.id: row for row in connection.execute(select(Bill).order_by(Bill.position))}
    cards = dict(connection.execute(select(StatementCard.account_id, StatementCard.bill_id)).all())
    links = {row["account_id"]: row["bill_id"] for row in records["statement_cards"]}
    if not cards.items() <= links.items():
        raise ValueError("Keep existing statement links.")
    active = []
    for bill in bills.values():
        if bill.legacy_index is None or bill.funding_id or bill.commitment_id:
            raise ValueError("Expected unconfigured legacy bills.")
        if historical_only(bill, records["month"], bill.id in cards.values()):
            continue
        active.append(bill.id)
    if [row["id"] for row in records["bills"] if row["id"] in bills] != active:
        raise ValueError("Keep active legacy bills in order and omit excluded history.")

    position = max(bill_indices(connection) | {row.position for row in bills.values()}, default=-1) + 1
    for row in records["bills"]:
        bill = bills.get(row["id"])
        if bill:
            if bill.name != row["name"]:
                raise ValueError("Keep legacy bill names.")
            connection.execute(update(Bill).where(Bill.id == bill.id).values(
                funding_id=row["funding_id"], commitment_id=row["commitment_id"],
            ))
        else:
            if row["id"] not in links.values() and not row["id"].startswith("service:"):
                raise ValueError("Add only new statements or service debits.")
            connection.execute(insert(Bill).values(**dict(row, position=position)))
            position += 1
    for account_id in links.keys() - cards.keys():
        connection.execute(insert(StatementCard).values(account_id=account_id, bill_id=links[account_id]))


def complete_legacy_plan(connection: Connection, draft: OnboardingDraft, expected_revision: int) -> SettingsPlan:
    """Save a reviewed legacy plan atomically and return its editable Settings representation."""
    if not connection.in_transaction():
        raise ValueError("Open a write transaction before completing a legacy plan.")
    db = connection.connection.driver_connection
    household = connection.execute(select(Household)).one_or_none()
    if (not household or household.state != "established" or household.reserve_cents is not None
            or not household.first_month or draft.household.firstMonth < household.first_month):
        raise ValueError("Expected an incomplete legacy household and a current planning month.")
    if household.plan_revision != expected_revision:
        raise ValueError("The household revision has changed.")
    if any(connection.execute(select(table).limit(1)).first() for table in (Income, Contribution)):
        raise ValueError("Income or contributions already exist.")
    if draft.household.cycleDay != str(finance_db.read_report_options(db).cycle_day or ""):
        raise ValueError("Keep the saved reporting cycle.")

    records, _ = prepare_plan(draft, expected_revision)
    with connection.begin_nested():
        _complete_accounts(connection, draft, records)
        _complete_services(connection, records)
        _complete_bills(connection, records)
        for table, key in (
            (AccountBalance, "balances"), (Income, "income"), (BillMonth, "bill_months"),
            (Contribution, "contributions"),
        ):
            if records[key]:
                connection.execute(insert(table), records[key])
        connection.execute(update(Household).values(
            name=draft.household.name.strip(), first_month=records["month"],
            reserve_cents=records["reserve_cents"], plan_revision=expected_revision + 1,
        ))
        connection.execute(update(MonthlyPlan).values(revision=MonthlyPlan.revision + 1))
        saved = read_settings(connection)
        if saved.readOnlyReason:
            raise ValueError(saved.readOnlyReason)
        return saved
