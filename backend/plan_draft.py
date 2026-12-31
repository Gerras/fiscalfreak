"""Validate a saved draft and map it to the planning records used by SQLite and review."""
import re
from datetime import date

from plan_calculations import COST_MONTHS, MAX_CENTS, REPEATED_BILLS, bill_dates, calculate_plan, pay_dates
from .schemas import OnboardingDraft, OnboardingReview


class PlanProblem(ValueError):
    def __init__(self, page, message):
        self.page = page
        super().__init__(message)


def require(condition, page, message):
    if not condition:
        raise PlanProblem(page, message)


def cents(value, page, *, balance=False):
    """Match the CAD input grammar without rounding or turning a blank into zero."""
    match = re.fullmatch(r"(-?)([0-9]*)(?:\.([0-9]{1,2}))?", value)
    require(match and (match[2] or match[3]), page, "Enter a complete amount in CAD.")
    amount = int(match[1] + match[2] + (match[3] or "").ljust(2, "0"))
    require(abs(amount) <= MAX_CENTS and (balance or amount >= 0), page, "Check the amount in CAD.")
    return amount


def day(value, page, limit=31):
    if not value:
        return None
    require(re.fullmatch(r"[0-9]{1,2}", value) and 1 <= int(value) <= limit,
            page, f"Enter a day from 1 to {limit}.")
    return int(value)


def valid_date(value, page):
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() == value:
            return parsed
    except ValueError:
        pass
    raise PlanProblem(page, "Enter a valid date in YYYY-MM-DD format.")


def section_rows(section, page):
    require(section.answer == ("listed" if section.rows else "none"), page,
            "Add at least one entry or confirm none.")
    require(all(row.name.strip() for row in section.rows), page, "Name each entry.")
    return section.rows


def account_records(draft, records):
    mappings = set()
    for position, row in enumerate(draft.accounts):
        require(row.name.strip(), "accounts", "Name each account.")
        require(len(row.lastFour) in (0, 4), "accounts", "Enter all four digits or leave them blank.")
        if row.provider:
            expected = "chequing" if row.provider == "scotia-bank" else "card"
            require(row.kind == expected, "accounts", "Choose an import format for this account type.")
            require(row.lastFour, "accounts", "Enter the last four digits for the import format.")
            mapping = (row.provider, row.lastFour)
            require(mapping not in mappings, "accounts", "Use a different import format or last four digits.")
            mappings.add(mapping)
        require(row.kind != "cash" or not (row.institution or row.lastFour), "accounts",
                "Remove the institution and last four digits from cash accounts.")
        if row.kind == "card":
            require(not (row.spending or row.balance or row.balanceDate), "accounts",
                    "Remove the balance and spending selection from your card.")
        else:
            require(not (row.closingDay or row.dueDay), "accounts", "Check the account type.")
            if row.spending or row.balance or row.balanceDate or row.kind == "savings":
                valid_date(row.balanceDate, "accounts")
                records["balances"].append(dict(
                    account_id=row.id, as_of=row.balanceDate, source="opening",
                    amount_cents=cents(row.balance, "accounts", balance=True),
                ))
        records["accounts"].append(dict(
            id=row.id, position=position, name=row.name.strip(), kind=row.kind, spending=row.spending,
            provider=row.provider or None, last_four=row.lastFour or None,
            institution=row.institution.strip() or None,
            closing_day=day(row.closingDay, "accounts"), due_day=day(row.dueDay, "accounts"),
        ))
    require(any(row.spending for row in draft.accounts), "accounts",
            "Include at least one account in available cash.")


def income_records(draft, records, cash):
    for row in section_rows(draft.income, "income"):
        require(row.accountId in cash, "income", "Select a deposit account for each income source.")
        source = dict(
            id=row.id, name=row.name.strip(), destination_id=row.accountId, frequency=row.frequency,
            amount_cents=cents(row.amount, "income"), payday=row.payday or None,
            day=day(row.day, "income"), second_day=day(row.secondDay, "income"),
        )
        try:
            pay_dates(records["month"], source)
        except ValueError:
            raise PlanProblem("income", "Check the schedule and pay dates for each source.") from None
        records["income"].append(source)


def repeated_bill(records, row):
    """Keep a per-payment commitment and one editable total for the initial month."""
    month = records["month"]
    amount = cents(row.amount, "bills")
    cost = dict(
        id=f"bill:{row.id}", amount_cents=amount, frequency=row.frequency, estimated=row.estimated,
        effective_from=month + "-01", first_due=row.due or None,
        due_day=day(row.day, "bills"), second_day=day(row.secondDay, "bills"),
    )
    try:
        dates = bill_dates(month, cost)
    except ValueError:
        raise PlanProblem("bills", "Check the payment dates for this bill.") from None
    total = amount * len(dates)
    remaining = cents(row.remaining, "bills")
    require(total <= MAX_CENTS, "bills", "The monthly total exceeds the amount limit.")
    require(remaining <= total, "bills", "Enter no more than this month's total.")
    records["commitments"].append(cost)
    records["bills"].append(dict(
        id=row.id, position=len(records["bills"]), name=row.name.strip(), commitment_id=cost["id"],
        funding_id=row.fundingId, included=1, carry=0, midmonth=True,
    ))
    records["bill_months"].append(dict(
        month=month, bill_id=row.id, amount_cents=total, remaining_cents=remaining,
        due=dates[0], awaiting_statement=False,
    ))


def add_bill(records, row, funding, page, *, statement=False):
    """Create one cost and its first occurrence. A statement has only a cash obligation."""
    month = records["month"]
    due = valid_date(row.due, page) if row.due else None
    awaiting = statement and row.awaitingStatement
    require(due or awaiting, page, "Enter a due date.")
    if statement:
        require(not (row.frequency or row.estimated), page, "Check the statement details.")
        require(not due or row.due[:7] == month, page, "Choose a due date in the first month.")
        commitment = None
    else:
        require(row.frequency in COST_MONTHS, page, "Choose a cost frequency.")
        first = date.fromisoformat(month + "-01")
        offset = 12 * (due.year - first.year) + due.month - first.month
        require(0 <= offset < COST_MONTHS[row.frequency], page, "Check the next due date.")
        commitment = f"bill:{row.id}" if page == "bills" else f"service:{row.id}"
        records["commitments"].append(dict(
            id=commitment, amount_cents=cents(row.amount, page), frequency=row.frequency,
            estimated=row.estimated, effective_from=first.isoformat(), due_day=due.day, first_due=row.due, second_day=None,
        ))
    bill_id = row.id if page == "bills" else f"service:{row.id}"
    records["bills"].append(dict(
        id=bill_id, position=len(records["bills"]), name=row.name.strip(), commitment_id=commitment,
        funding_id=funding, included=1, carry=0, midmonth=bool(due and due.day <= 15),
    ))
    if row.due and row.due[:7] != month:
        require(not row.remaining, page, "Remove the remaining amount for a future payment.")
    else:
        if awaiting:
            require(not (row.amount or row.remaining), page, "Clear amounts on an unknown statement.")
            amount = remaining = None
        else:
            amount, remaining = cents(row.amount, page), cents(row.remaining, page)
            require(remaining <= amount, page, "The amount still due cannot exceed the total.")
        records["bill_months"].append(dict(
            month=month, bill_id=bill_id, amount_cents=amount, remaining_cents=remaining,
            due=row.due or None, awaiting_statement=awaiting,
        ))
    return commitment


def bill_records(draft, records, cash, cards):
    linked = set()
    for row in section_rows(draft.bills, "bills"):
        require(row.fundingId in cash, "bills", "Select a funding account for each bill.")
        require(row.cardIds or not row.awaitingStatement, "bills", "Select a card for the statement.")
        if row.frequency in REPEATED_BILLS:
            require(not row.cardIds, "bills", "Use one payment for a card statement.")
            repeated_bill(records, row)
            continue
        require(not (row.day or row.secondDay), "bills", "Check the payment days for this bill.")
        for card in row.cardIds:
            require(card in cards and card not in linked, "bills", "Link each card to one statement.")
            linked.add(card)
            records["statement_cards"].append(dict(account_id=card, bill_id=row.id))
        add_bill(records, row, row.fundingId, "bills", statement=bool(row.cardIds))
    require(linked == cards, "bills", "Add a statement for each card.")


def service_records(draft, records, cash, cards):
    shareable = {cost["id"] for cost in records["commitments"] if cost["frequency"] in COST_MONTHS}
    bills = {row["id"]: row for row in records["bills"] if row["commitment_id"] in shareable}
    for row in section_rows(draft.services, "services"):
        payment = row.paymentId
        if row.billId:
            require(not (payment or row.amount or row.frequency or row.due or row.remaining or row.estimated),
                    "services", "Clear the separate payment details for a linked service.")
            bill = bills.pop(row.billId, None)
            require(bill, "services", "Link each service to a different regular bill.")
            commitment, payment = bill["commitment_id"], bill["funding_id"]
        elif payment in cards:
            require(not (row.due or row.remaining), "services", "Use the card statement for payments.")
            require(row.frequency, "services", "Choose a cost frequency.")
            commitment = f"service:{row.id}"
            records["commitments"].append(dict(
                id=commitment, amount_cents=cents(row.amount, "services"), frequency=row.frequency,
                estimated=row.estimated, effective_from=records["month"] + "-01",
                due_day=None, first_due=None, second_day=None,
            ))
        else:
            require(payment in cash, "services", "Select a payment account for each service.")
            commitment = add_bill(records, row, payment, "services")
        records["services"].append(dict(
            id=row.id, name=row.name.strip(), payment_id=payment, commitment_id=commitment,
            legacy_position=len(records["services"]),
        ))


def savings_records(draft, records, cash):
    section = draft.savings
    existing = any(row.kind == "savings" for row in draft.accounts)
    require(section.existing == ("listed" if existing else "none"), "savings",
            "Confirm the savings accounts you have listed.")
    records["reserve_cents"] = cents(section.reserve, "savings")
    destinations = {row.id for row in draft.accounts if row.id in cash and not row.spending}
    for row in section_rows(section, "savings"):
        require(row.sourceId in cash, "savings", "Choose a funding account for the transfer.")
        require(not row.destinationId or (row.destinationId in destinations and row.destinationId != row.sourceId),
                "savings", "Choose a different destination outside spending cash.")
        valid_date(row.due, "savings")
        require(row.due[:7] == records["month"], "savings", "Choose a date in the first month.")
        amount, remaining = cents(row.amount, "savings"), cents(row.remaining, "savings")
        require(remaining <= amount, "savings", "The amount still due cannot exceed the transfer.")
        records["contributions"].append(dict(
            id=row.id, name=row.name.strip(), source_id=row.sourceId,
            destination_id=row.destinationId or None, due=row.due, amount_cents=amount, remaining_cents=remaining,
        ))


def prepare_plan(draft: OnboardingDraft, revision: int):
    """Build a single set of records for both the calculator and the completion transaction."""
    household = draft.household
    require(household.name.strip(), "household", "Enter a household name.")
    valid_date(household.firstMonth + "-01", "household")
    day(household.cycleDay, "household", 28)
    records = dict(month=household.firstMonth, accounts=[], balances=[], income=[], bills=[],
                   commitments=[], bill_months=[], services=[], statement_cards=[], contributions=[])
    account_records(draft, records)
    cards = {row.id for row in draft.accounts if row.kind == "card"}
    cash = {row.id for row in draft.accounts} - cards
    income_records(draft, records, cash)
    bill_records(draft, records, cash, cards)
    service_records(draft, records, cash, cards)
    savings_records(draft, records, cash)
    plan = calculate_plan(**records)
    acknowledge = bool(plan["awaiting_statements"] or plan["forecast_cents"] < 0 or plan["shortfall_cents"]
                       or any(account["shortfall_cents"] or (account["known_remaining_cents"] and not account["verified"])
                              for account in plan["accounts"].values()))
    return records, OnboardingReview(revision=revision, requires_acknowledgement=acknowledge, **plan)
