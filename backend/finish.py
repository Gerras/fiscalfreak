"""Review and commit the saved draft in the caller's transaction."""
from fastapi import HTTPException
from sqlalchemy import delete, insert, select, update

import finance_db
import plan_records
from database.models import (
    AccountBalance, Bill, BillMonth, Commitment, Contribution, Draft, Household, Income, MonthlyPlan,
    PlanAccount, Service, StatementCard, accounts, recurring, report_options,
)
from .onboarding import read_onboarding
from .plan_draft import PlanProblem, day, prepare_plan
from .schemas import FinishedPlan, FinishRequest, ReviewIssue


def current_plan(connection, revision):
    """Bind each calculation to the exact revision the user is looking at."""
    current = read_onboarding(connection)
    if current.state != "draft" or current.revision != revision:
        raise HTTPException(409, "This draft has changed or setup is already complete.")
    return current, *prepare_plan(current.draft, revision)


def review_plan(connection, revision):
    try:
        return current_plan(connection, revision)[2]
    except PlanProblem as error:
        return ReviewIssue(page=error.page, message=str(error))


def write_records(connection, records):
    """Write each parent before its dependants, including directly debited services."""
    connection.execute(insert(accounts), [{"id": row["id"]} for row in records["accounts"]])
    for model, key in (
        (PlanAccount, "accounts"), (AccountBalance, "balances"), (Income, "income"),
        (Commitment, "commitments"), (Bill, "bills"), (BillMonth, "bill_months"),
        (StatementCard, "statement_cards"), (Service, "services"), (Contribution, "contributions"),
    ):
        if records[key]:
            connection.execute(insert(model), records[key])
    connection.execute(insert(MonthlyPlan).values(month=records["month"], revision=0))

    if records["services"]:
        costs = {row["id"]: row for row in records["commitments"]}
        rules = []
        for service in records["services"]:
            cost = costs[service["commitment_id"]]
            rules.append(dict(
                id=service["id"], name=service["name"], amount=cost["amount_cents"] / 100,
                frequency=cost["frequency"], billing_day=cost["due_day"], status="active", category="Services",
            ))
        finance_db.write_rules(connection, "recurring", rules)
    plan_records.sync_opening_savings(connection, records["accounts"], records["balances"])


def finish_plan(connection, submission: FinishRequest):
    """Revalidate under the write lock. A rollback leaves the entire draft available for retry."""
    try:
        current, records, review = current_plan(connection, submission.revision)
    except PlanProblem as error:
        raise HTTPException(400, str(error)) from None
    if current.page not in ("review", "finish"):
        raise HTTPException(400, "Review the plan before finishing.")
    if review.requires_acknowledgement and not submission.acknowledged:
        raise HTTPException(400, "Acknowledge the missing information or shortfall.")
    # A dashboard edit while setup was open must never be overwritten by the new plan.
    for table in (accounts, MonthlyPlan, recurring, report_options):
        if connection.execute(select(table).limit(1)).first():
            raise HTTPException(409, "This household already has planning data.")

    household = current.draft.household
    write_records(connection, records)
    if household.cycleDay:
        connection.execute(insert(report_options).values(
            id=1, cycle_day=day(household.cycleDay, "household", 28), include_pending=0,
        ))
    connection.execute(delete(Draft).where(Draft.id == 1))
    connection.execute(update(Household).where(Household.id == 1).values(
        state="established", name=household.name.strip(), first_month=review.month,
        reserve_cents=review.reserve_cents,
    ))
    return FinishedPlan(
        name=household.name.strip(), accounts=len(records["accounts"]), bills=len(records["bills"]),
        services=len(records["services"]), awaiting_statements=len(review.awaiting_statements),
    )
