"""Calculate one calendar month's plan from active planning records, without I/O."""
from calendar import monthrange
from collections.abc import Mapping
from datetime import date

MAX_CENTS = 10**12
REPEATED_BILLS = {"weekly", "biweekly", "twice-monthly"}
COST_MONTHS = {"monthly": 1, "quarterly": 3, "annual": 12}


def _amount(value, field, *, balance=False):
    if type(value) is not int or abs(value) > MAX_CENTS or (value < 0 and not balance):
        raise ValueError(f"Invalid {field} in cents")
    return value


def _flag(value, field, *, optional=False):
    """Accept boolean inputs and the integer flags stored in SQLite."""
    if optional and value is None:
        return False
    if type(value) not in (bool, int) or value not in (0, 1):
        raise ValueError(f"Invalid {field} flag")
    return bool(value)


def _date(value, field):
    if isinstance(value, str):
        try:
            parsed = date.fromisoformat(value)
            if parsed.isoformat() == value:
                return parsed
        except ValueError:
            pass
    raise ValueError(f"Invalid {field}, expected YYYY-MM-DD")


def _day(first, day):
    if type(day) is not int or not 1 <= day <= 31:
        raise ValueError("Expected a day from 1 to 31")
    last = monthrange(first.year, first.month)[1]
    return first.replace(day=min(day, last)).isoformat()


def pay_dates(month, source):
    """Return each deposit date, retaining both deposits when short months clip two days."""
    first = _date(f"{month}-01", "month")
    frequency = source.get("frequency")
    payday, day, second = (source.get(key) for key in ("payday", "day", "second_day"))
    if frequency in ("weekly", "biweekly", "irregular"):
        if day is not None or second is not None:
            raise ValueError("Unexpected monthly pay days")
        if frequency == "irregular":
            if payday is None:
                return []
            if _date(payday, "payday").replace(day=1) != first:
                raise ValueError("Irregular payday must be in the selected month")
            return [payday]
        anchor = _date(payday, "payday")
        interval = 7 if frequency == "weekly" else 14
        start = 1 + (anchor - first).days % interval
        last = monthrange(first.year, first.month)[1]
        return [_day(first, n) for n in range(start, last + 1, interval)]

    if payday is not None:
        raise ValueError("Unexpected payday for a monthly schedule")
    if frequency == "monthly" and second is None:
        return [_day(first, day)]
    if frequency == "twice-monthly":
        dates = [_day(first, day), _day(first, second)]
        if day == second:
            raise ValueError("Expected distinct pay days")
        return sorted(dates)
    raise ValueError("Invalid income schedule")


def bill_dates(month, commitment):
    """Use the same weekday, fortnight and month-end rules as income."""
    return pay_dates(month, dict(
        frequency=commitment["frequency"], payday=commitment.get("first_due"),
        day=commitment.get("due_day"), second_day=commitment.get("second_day"),
    ))


def _payments(month, commitment, item):
    """Apply money already paid to the earliest instalments first."""
    dates = bill_dates(month, commitment)
    amount = _amount(commitment["amount_cents"], "payment")
    if item["amount_cents"] != amount * len(dates):
        raise ValueError("Bill total does not match its schedule")
    paid = item["amount_cents"] - item["remaining_cents"]
    for number, due in enumerate(dates, start=1):
        applied = min(paid, amount)
        yield dict(item, due=due, payment_number=number, amount_cents=amount, remaining_cents=amount - applied)
        paid -= applied


def prorate_cents(amount_cents, months):
    """Round each item separately, including signed credits in older registers."""
    rounded = (abs(amount_cents) + months // 2) // months
    return -rounded if amount_cents < 0 else rounded


def monthly_equivalent(amount_cents, frequency):
    """Round each cost to the nearest monthly cent, with half cents rounded up."""
    amount = _amount(amount_cents, "cost")
    if not isinstance(frequency, str) or frequency not in COST_MONTHS:
        raise ValueError("Invalid cost frequency")
    return prorate_cents(amount, COST_MONTHS[frequency])


def _index(rows, label, key="id"):
    """Reject duplicate identities or duplicate one-to-one links before calculating."""
    result = {}
    for row in rows:
        if not isinstance(row, Mapping):
            raise ValueError(f"Invalid {label} row")
        identifier = row.get(key)
        if not isinstance(identifier, str) or not identifier.strip() or identifier in result:
            raise ValueError(f"Invalid or duplicate {label} {key}")
        result[identifier] = row
    return result


def _remaining(row, amount):
    remaining = _amount(row.get("remaining_cents"), "remaining amount")
    if remaining > amount:
        raise ValueError("Remaining amount exceeds planned amount")
    return remaining


def _account(value, accounts, cards, field):
    if not isinstance(value, str) or value not in accounts or value in cards:
        raise ValueError(f"Invalid {field} account")
    return value


def _income(month, sources, accounts, cards):
    deposits = []
    for source in sources.values():
        destination = _account(source.get("destination_id"), accounts, cards, "income destination")
        dates = pay_dates(month, source)
        amount = _amount(source.get("amount_cents"), "income")
        estimated = source["frequency"] == "irregular"
        deposits.append(dict(
            id=source["id"], destination_id=destination, pay_dates=dates, estimated=estimated,
            amount_cents=amount, monthly_cents=amount if estimated else amount * len(dates),
        ))
    return deposits


def _bill(first, bill, row, commitment, statement):
    """A statement is a cash obligation only. A monthly exception overrides its default."""
    if row.get("month") != first.isoformat()[:7]:
        raise ValueError("Bill month does not match the selected month")
    awaiting = _flag(row.get("awaiting_statement"), "awaiting statement", optional=True)
    amount = row.get("amount_cents")
    due = row.get("due")
    if awaiting:
        if not statement or amount is not None or row.get("remaining_cents") is not None:
            raise ValueError("Only an unknown statement can await information")
        remaining = None
    else:
        if amount is None and commitment:
            amount = commitment.get("amount_cents")
        amount = _amount(amount, "bill")
        remaining = _remaining(row, amount)
        if due is None and commitment and commitment.get("due_day") is not None:
            due = _day(first, commitment["due_day"])
    if due is not None and _date(due, "bill due date").replace(day=1) != first:
        raise ValueError("Bill due date must be in the selected month")
    if due is None and not awaiting:
        raise ValueError("Missing bill due date")
    return dict(
        id=bill["id"], kind="statement" if statement else "bill", account_id=bill["funding_id"],
        due=due, amount_cents=amount, remaining_cents=remaining,
    )


def _costs_and_bills(first, accounts, commitments, bills, bill_months, services, cards):
    """Join by commitment ID so an internet bill and its service share one cost."""
    statements = set()
    for card in cards.values():
        key = card.get("bill_id")
        if not isinstance(key, str) or key not in bills or card["account_id"] not in accounts:
            raise ValueError("Unknown account or bill in statement link")
        statements.add(key)
    if any(accounts[key]["spending"] for key in cards):
        raise ValueError("A card cannot be spending cash")
    if not bill_months.keys() <= bills.keys():
        raise ValueError("Unknown bill in monthly records")

    linked = _index((bill for bill in bills.values() if bill.get("commitment_id") is not None),
                    "bill", "commitment_id")
    by_service = _index(services.values(), "service", "commitment_id")
    if (linked.keys() | by_service.keys()) != commitments.keys():
        raise ValueError("Missing or unlinked commitment")

    obligations = {}
    costs = []
    for key, bill in bills.items():
        _account(bill.get("funding_id"), accounts, cards, "bill funding")
        commitment = commitments.get(bill.get("commitment_id"))
        if key in statements and commitment:
            raise ValueError("A statement cannot also be a cost commitment")
        if key not in bill_months:
            if commitment and commitment.get("frequency") in ("annual", "quarterly"):
                continue
            raise ValueError("Missing monthly bill record")
        item = _bill(first, bill, bill_months[key], commitment, key in statements)
        obligations[key] = item
        if not commitment and key not in statements:
            costs.append(dict(bill_id=key, frequency="monthly", amount_cents=item["amount_cents"],
                              monthly_cents=item["amount_cents"], estimated=False))

    for key, commitment in commitments.items():
        bill = linked.get(key)
        service = by_service.get(key)
        if service:
            payment = service.get("payment_id")
            if not isinstance(payment, str) or payment not in accounts:
                raise ValueError("Invalid service payment account")
            if bill and payment != bill["funding_id"]:
                raise ValueError("Invalid service payment account")
            if not bill and payment not in cards:
                raise ValueError("A direct debit requires a linked bill")
        if commitment.get("due_day") is not None:
            _day(first, commitment["due_day"])
        amount = _amount(commitment.get("amount_cents"), "commitment")
        frequency = commitment.get("frequency")
        if frequency in REPEATED_BILLS:
            if not bill or service:
                raise ValueError("Expected a standalone bill")
            monthly = obligations[bill["id"]]["amount_cents"]
        else:
            if bill and bill["id"] in obligations:
                amount = obligations[bill["id"]]["amount_cents"]
            monthly = monthly_equivalent(amount, frequency)
        estimated = _flag(commitment.get("estimated"), "estimate", optional=True)
        costs.append(dict(
            commitment_id=key, bill_id=bill["id"] if bill else None,
            service_id=service["id"] if service else None, frequency=frequency,
            amount_cents=amount, monthly_cents=monthly,
            estimated=estimated,
        ))
    payments = []
    for key, item in obligations.items():
        cost = commitments.get(bills[key].get("commitment_id"))
        if cost and cost["frequency"] in REPEATED_BILLS:
            payments.extend(_payments(first.isoformat()[:7], cost, item))
        else:
            payments.append(item)
    return costs, payments


def _contributions(first, contributions, accounts, cards):
    savings = []
    for row in contributions.values():
        source = _account(row.get("source_id"), accounts, cards, "contribution source")
        destination = row.get("destination_id")
        if destination is not None:
            _account(destination, accounts, cards, "savings destination")
            if destination == source or accounts[destination]["spending"]:
                raise ValueError("Invalid savings destination")
        due = _date(row.get("due"), "contribution due date")
        if due.replace(day=1) != first:
            raise ValueError("Contribution must be due in the selected month")
        amount = _amount(row.get("amount_cents"), "planned savings")
        savings.append(dict(
            id=row["id"], kind="contribution", account_id=source, due=row["due"],
            amount_cents=amount, remaining_cents=_remaining(row, amount),
        ))
    return savings


def _cash(accounts, balances, obligations, reserve):
    """Withhold only the cash results that depend on an unknown or unverified input."""
    if not balances.keys() <= accounts.keys():
        raise ValueError("Unknown balance account")
    payments = {key: [] for key in accounts}
    for item in obligations:
        payments[item["account_id"]].append(item["remaining_cents"])
    by_account = {}
    for key, account in accounts.items():
        row = balances.get(key)
        balance = as_of = None
        verified = False
        if row:
            balance = _amount(row.get("amount_cents"), "balance", balance=True)
            as_of = _date(row.get("as_of"), "balance date").isoformat()
            verified = _flag(row.get("verified", True), "balance verification")
        due = payments[key]
        known = sum(value for value in due if value is not None)
        available = balance - known if verified and None not in due else None
        by_account[key] = dict(
            spending=bool(account["spending"]), balance_cents=balance, as_of=as_of, verified=verified,
            known_remaining_cents=known, available_cents=available,
            shortfall_cents=max(0, -available) if available is not None else None,
        )

    spending = [row for row in by_account.values() if row["spending"]]
    cash = available = None
    if all(row["verified"] for row in spending):
        cash = sum(row["balance_cents"] for row in spending)
    if all(row["available_cents"] is not None for row in spending):
        available = sum(row["available_cents"] for row in spending) - reserve
    return dict(
        accounts=by_account, balance_cents=cash, reserve_cents=reserve, available_cents=available,
        shortfall_cents=max(0, -available) if available is not None else None,
    )


def calculate_plan(month, *, reserve_cents, accounts, balances, income, commitments, bills,
                   bill_months, services, statement_cards, contributions):
    """Review explicitly supplied rows for one YYYY-MM, using planning table column names.

    Pass empty lists for declared none. Provide one current balance per account where known,
    marked verified=False if a confirmed movement may be missing. Omit the monthly row for
    a quarterly or annual bill with no payment this month. Its monthly equivalent still
    counts. Every other bill requires a monthly row. An explicit awaiting statement may
    omit its amount and remainder.
    """
    first = _date(f"{month}-01", "month")
    reserve = _amount(reserve_cents, "reserve")
    accounts = _index(accounts, "account")
    for row in accounts.values():
        _flag(row.get("spending"), "spending")
        for key in ("closing_day", "due_day"):
            if row.get(key) is not None:
                _day(first, row[key])
    if not any(row["spending"] for row in accounts.values()):
        raise ValueError("Select at least one spending account")
    cards = _index(statement_cards, "statement card", "account_id")
    deposits = _income(month, _index(income, "income"), accounts, cards)
    costs, obligations = _costs_and_bills(
        first, accounts, _index(commitments, "commitment"), _index(bills, "bill"),
        _index(bill_months, "bill month", "bill_id"), _index(services, "service"), cards,
    )
    savings = _contributions(first, _index(contributions, "contribution"), accounts, cards)
    income_cents = sum(row["monthly_cents"] for row in deposits)
    costs_cents = sum(row["monthly_cents"] for row in costs)
    planned = sum(row["amount_cents"] for row in savings)
    schedule = sorted(obligations + savings, key=lambda row: (row["due"] is None, row["due"]))
    return dict(
        month=month, income=deposits, costs=costs, obligations=schedule,
        income_cents=income_cents, costs_cents=costs_cents, planned_savings_cents=planned,
        forecast_cents=income_cents - costs_cents - planned,
        known_bills_cents=sum(row["amount_cents"] for row in obligations
                              if row["amount_cents"] is not None),
        known_remaining_bills_cents=sum(row["remaining_cents"] for row in obligations
                                        if row["remaining_cents"] is not None),
        awaiting_statements=[row["id"] for row in obligations if row["amount_cents"] is None],
        remaining_savings_cents=sum(row["remaining_cents"] for row in savings),
        **_cash(accounts, _index(balances, "balance", "account_id"), schedule, reserve),
    )
