"""Read established planning records and save one validated section at a time."""
from dataclasses import replace

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import delete, insert, select, update
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

import finance_db
import plan_records
from monthly import historical_only
from plan_calculations import REPEATED_BILLS
from database.models import (
    AccountBalance, Bill, BillMonth, Commitment, Contribution, Household, Income, MonthlyPlan,
    PlanAccount, StatementCard, accounts,
)
from .plan_draft import PlanProblem, day, prepare_plan, require
from .settings_costs import editable_service, save_costs, service_register
from .schemas import OnboardingDraft, SettingsPlan, SettingsUpdate


def money(cents):
    """Format saved cents as editable CAD text, preserving blanks and explicit zeros."""
    if cents is None:
        return ""
    dollars, fraction = divmod(abs(cents), 100)
    return f"{'-' if cents < 0 else ''}{dollars}.{fraction:02d}"


def section(rows):
    return dict(answer="listed" if rows else "none", rows=rows)


def account_values(connection, active):
    balances = {}
    for row in connection.execute(select(AccountBalance).where(
        AccountBalance.source == "opening"
    ).order_by(AccountBalance.as_of)):
        balances[row.account_id] = row
    result = []
    for row in active:
        balance = balances.get(row.id)
        result.append(dict(
            id=row.id, name=row.name, kind=row.kind, institution=row.institution or "",
            provider=row.provider or "", lastFour=row.last_four or "", spending=bool(row.spending),
            balance=money(balance.amount_cents) if balance else "",
            balanceDate=balance.as_of if balance else "", closingDay=str(row.closing_day or ""),
            dueDay=str(row.due_day or ""),
        ))
    return result


def cost_values(connection, month, costs, register):
    """Distinguish a service's own debit from a link to a separately entered bill."""
    months = {row.bill_id: row for row in connection.execute(
        select(BillMonth).where(BillMonth.month == month)
    )}
    cards = {}
    for row in connection.execute(select(StatementCard).order_by(StatementCard.account_id)):
        cards.setdefault(row.bill_id, []).append(row.account_id)

    def details(cost, occurrence):
        if cost and cost.frequency in REPEATED_BILLS:
            if not occurrence:
                raise ValueError("Missing monthly bill record")
            return dict(
                amount=money(cost.amount_cents), remaining=money(occurrence.remaining_cents),
                frequency=cost.frequency, estimated=bool(cost.estimated), due=cost.first_due or "",
                day=str(cost.due_day or ""), secondDay=str(cost.second_day or ""),
            )
        return dict(
            amount=money(occurrence.amount_cents if occurrence else cost.amount_cents),
            remaining=money(occurrence.remaining_cents) if occurrence else "",
            due=(occurrence.due if occurrence else cost.first_due) or "",
            frequency=cost.frequency if cost else "", estimated=bool(cost and cost.estimated),
        )

    bills, services, by_cost = [], [], {}
    for row in connection.execute(select(Bill).order_by(Bill.position)):
        if historical_only(row, month, row.id in cards):
            continue
        cost = costs.get(row.commitment_id)
        occurrence = months.get(row.id)
        if not (cost or occurrence):
            raise ValueError("Missing bill schedule")
        if cost:
            by_cost[cost.id] = row
        if not row.id.startswith("service:"):
            bills.append(dict(
                id=row.id, name=row.name, fundingId=row.funding_id, cardIds=cards.get(row.id, []),
                awaitingStatement=bool(occurrence and occurrence.awaiting_statement),
                **details(cost, occurrence),
            ))
    for row, rule in register.values():
        cost = costs[row.commitment_id]
        bill_row = by_cost.get(row.commitment_id)
        if (cost.amount_cents != round(rule["amount"] * 100) or cost.frequency != rule["frequency"]
                or (rule.get("billing_day") is not None and cost.due_day != rule["billing_day"])):
            raise ValueError("Recurring service does not match its commitment")
        if not editable_service(row, rule):
            if bill_row:
                raise ValueError("Inactive or unassigned service still has a bill")
            continue
        bill = bill_row.id if bill_row else None
        if bill_row and bill_row.funding_id != row.payment_id:
            raise ValueError("Service and bill use different payment accounts")
        if bill and bill.startswith("service:") and bill != f"service:{row.id}":
            raise ValueError("Missing direct debit service")
        linked = bill and bill != f"service:{row.id}"
        if linked:
            values = dict(amount="", remaining="", due="", frequency="", estimated=False)
        else:
            values = details(cost, months.get(bill))
        services.append(dict(
            id=row.id, name=row.name, billId=bill if linked else "",
            paymentId="" if linked else row.payment_id, **values,
        ))
    if any(row.id.startswith("service:") and row.id[8:] not in register for row in by_cost.values()):
        raise ValueError("Missing direct debit service")
    return section(bills), section(services)


def read_settings(connection):
    household = connection.execute(select(Household)).one_or_none()
    if not household or household.state != "established":
        raise HTTPException(409, "Finish setup before editing the plan.")
    db = connection.connection.driver_connection
    cycle = finance_db.read_report_options(db).cycle_day
    header = dict(name=household.name or "", firstMonth=household.first_month or "", cycleDay=str(cycle or ""))
    rows = connection.execute(select(PlanAccount).order_by(PlanAccount.position)).all()
    active = [row for row in rows if not row.archived]
    result = dict(revision=household.plan_revision, archivedAccounts=[row.id for row in rows if row.archived],
                  overrides=finance_db.read_plans(db))
    try:
        if household.reserve_cents is None or any(not row.kind for row in active):
            return SettingsPlan(**result, plan=OnboardingDraft(household=header, accounts=[]),
                                readOnlyReason="Complete the legacy plan’s account details and reserve before editing.")
        stored = {row.id: row for row in connection.execute(select(Commitment))}
        register = service_register(connection)
        bills, services = cost_values(connection, household.first_month, stored, register)
        income = section([dict(
            id=row.id, name=row.name, amount=money(row.amount_cents), accountId=row.destination_id,
            frequency=row.frequency, payday=row.payday or "", day=str(row.day or ""),
            secondDay=str(row.second_day or ""),
        ) for row in connection.execute(select(Income))])
        savings = section([dict(
            id=row.id, name=row.name, sourceId=row.source_id, destinationId=row.destination_id or "",
            due=row.due, amount=money(row.amount_cents), remaining=money(row.remaining_cents),
        ) for row in connection.execute(select(Contribution))])
        savings.update(reserve=money(household.reserve_cents),
                       existing="listed" if any(row.kind == "savings" for row in active) else "none")
        plan = OnboardingDraft(household=header, accounts=account_values(connection, active),
                               income=income, bills=bills, services=services, savings=savings)
        records, _ = prepare_plan(plan, household.plan_revision)
        plan_records.restore_service_commitments(records, {key: row for key, (row, _) in register.items()}, stored)
        for row in records["commitments"]:
            cost = stored[row["id"]]
            if cost.amount_cents != row["amount_cents"] or cost.due_day != row["due_day"]:
                return SettingsPlan(**result, plan=plan, readOnlyReason=(
                    "A recurring cost differs from its saved bill. Reconcile the amounts and dates before editing."
                ))
    except (ValueError, KeyError):
        return SettingsPlan(**result, plan=OnboardingDraft(household=header, accounts=[]),
                            readOnlyReason="This household lacks a complete editable plan.")
    return SettingsPlan(**result, plan=plan, readOnlyReason=None)


def save_accounts(connection, records, previous):
    """Update import mappings in place and retain account history."""
    old = {row.id: row for row in previous.accounts}
    changes = records["accounts"]
    current = {row["id"] for row in changes}
    removed = old.keys() - current
    if removed:
        connection.execute(update(PlanAccount).where(PlanAccount.id.in_(removed)).values(archived=1))
    # Release unique positions before a reorder. Archived accounts retain their identity.
    connection.execute(update(PlanAccount).values(position=None))
    for row in changes:
        identifier = row["id"]
        if identifier in old:
            require(row["kind"] == old[identifier].kind, "accounts", "Keep the original account type.")
            connection.execute(update(PlanAccount).where(PlanAccount.id == identifier).values(**row))
        else:
            require(not connection.scalar(select(accounts.c.id).where(accounts.c.id == identifier)),
                    "accounts", "Choose a new ID for each new account.")
            connection.execute(insert(accounts).values(id=identifier))
            connection.execute(insert(PlanAccount).values(**row))
    with_balance = {row["account_id"] for row in records["balances"]}
    require(not any(old[key].balanceDate and key not in with_balance for key in old.keys() & current),
            "accounts", "Keep the recorded balance and date.")
    for row in records["balances"]:
        prior = old.get(row["account_id"])
        require(not prior or row["as_of"] >= prior.balanceDate, "accounts", "Keep earlier dated balances.")
        statement = sqlite_insert(AccountBalance).values(**row)
        connection.execute(statement.on_conflict_do_update(
            index_elements=["account_id", "as_of", "source"], set_={"amount_cents": row["amount_cents"]},
        ))


def save_settings(connection, submission: SettingsUpdate):
    """Merge under the write lock and validate all links before updating the selected section."""
    current = read_settings(connection)
    if submission.revision != current.revision:
        raise HTTPException(409, "This plan was updated in another tab.")
    if current.readOnlyReason:
        raise HTTPException(409, current.readOnlyReason)
    edit = submission.edit
    previous = current.plan
    try:
        fields = previous.model_dump()
        fields[edit.section] = edit.values
        if edit.section == "accounts":
            # Older clients omit the provider. Only an explicit None selection clears it.
            providers = {row.id: row.provider for row in previous.accounts}
            fields["accounts"] = [
                row if "provider" in row.model_fields_set else row.model_copy(
                    update={"provider": providers.get(row.id, "")}
                ) for row in edit.values
            ]
            require(all(row.id in providers or row.has_new_id() for row in edit.values),
                    "accounts", "Choose a new ID for each new account.")
            fields["savings"]["existing"] = "listed" if any(r.kind == "savings" for r in edit.values) else "none"
        plan = OnboardingDraft.model_validate(fields)
        require(plan.household.firstMonth == previous.household.firstMonth, "household",
                "Keep the original first planning month.")
        records, _ = prepare_plan(plan, submission.revision)
        revision = submission.revision + 1
        values = dict(plan_revision=revision)
        db = connection.connection.driver_connection
        if edit.section == "household":
            values.update(name=plan.household.name.strip())
            finance_db.save_report_options(db, replace(
                finance_db.read_report_options(db), cycle_day=day(plan.household.cycleDay, "household", 28),
            ))
        elif edit.section == "accounts":
            require(not set(current.archivedAccounts).intersection(r.id for r in plan.accounts),
                    "accounts", "Choose a new ID for each new account.")
            save_accounts(connection, records, previous)
        elif edit.section == "income":
            connection.execute(delete(Income))
            if records["income"]:
                connection.execute(insert(Income), records["income"])
        elif edit.section == "savings":
            values.update(reserve_cents=records["reserve_cents"])
            connection.execute(delete(Contribution))
            if records["contributions"]:
                connection.execute(insert(Contribution), records["contributions"])
        else:
            save_costs(connection, records, edit.section)
        connection.execute(update(Household).where(Household.id == 1).values(**values))
        if edit.section in ("accounts", "bills", "services", "savings"):
            connection.execute(update(MonthlyPlan).values(revision=MonthlyPlan.revision + 1))
        saved = read_settings(connection)
        require(not saved.readOnlyReason, edit.section, "This edit would leave an incomplete plan.")
        return saved
    except PlanProblem as error:
        raise HTTPException(400, str(error)) from None
    except ValidationError:
        raise HTTPException(400, "Invalid plan") from None
