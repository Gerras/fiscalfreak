"""Read the local Monthly plan and collect dated bank balances and statement PDFs."""
import csv
import datetime as dt
from decimal import Decimal
import re

from sqlalchemy import func, select

from database.models import (
    AccountBalance, Bill, BillMonth, Commitment, Contribution, Household, MonthlyPlan, PlanAccount, StatementCard,
)
import finance_db
from plan_calculations import REPEATED_BILLS


def minor_units(value):
    if value in (None, ""):
        return None
    return int(round(Decimal(str(value).replace(",", "").replace("$", "")) * 100))


def historical_only(bill, first_month, has_card):
    """Identify an excluded legacy slot with no obligation in the completed plan."""
    return bool(
        bill.legacy_index is not None and first_month and bill.exclude_from
        and bill.exclude_from <= first_month and bill.funding_id is None
        and bill.commitment_id is None and not has_card
    )


def _bill_defaults(connection, snapshot, first_month=None):
    """Keep original override keys for migrated bills and use saved positions for new bills."""
    names, defaults = [], []
    card = select(StatementCard.bill_id).where(StatementCard.bill_id == Bill.id).exists()
    bills = select(Bill, card.label("card"), PlanAccount.spending, Commitment.frequency,
                   Commitment.amount_cents, Commitment.effective_from, Commitment.first_due,
                   Commitment.due_day, Commitment.second_day).outerjoin(
        Commitment, Commitment.id == Bill.commitment_id
    ).outerjoin(
        PlanAccount, PlanAccount.id == Bill.funding_id
    ).order_by(Bill.position)
    for row in connection.execute(bills).mappings():
        index = row["legacy_index"] if row["legacy_index"] is not None else row["position"]
        names.append(row["name"] or f"Bill {index + 1}")
        defaults.append(dict(index=index, card=bool(row["card"]), spending=row["spending"] != 0,
                             midmonth=bool(row["midmonth"]), include=bool(row["included"]),
                             carry=bool(row["carry"]), excludeFrom=row["exclude_from"]))
        if historical_only(row, first_month, row["card"]):
            defaults[-1]["historicalOnly"] = True
        if row["legacy_index"] is None and first_month:
            defaults[-1]["activeFrom"] = first_month
        if row["frequency"] in REPEATED_BILLS or (
            row["frequency"] == "monthly" and row["effective_from"] and row["due_day"]
        ):
            defaults[-1]["schedule"] = dict(
                frequency=row["frequency"], start=row["effective_from"][:7], amount=row["amount_cents"],
                due=row["first_due"] or "", day=str(row["due_day"] or ""),
                secondDay=str(row["second_day"] or ""),
            )

    # A predecessor database may have amounts without a corresponding household profile.
    # Only identify the slots that actually exist, without borrowing example bill names.
    indices = set(range(len(snapshot["remaining"])))
    for amounts in snapshot["history"].values():
        indices.update(range(len(amounts) - 1))
    db = connection.connection.driver_connection
    for field, in db.execute("SELECT DISTINCT field FROM monthly_overrides"):
        if match := re.fullmatch(r"(?:midmonth|include|carry|amount|remaining)-(\d+)", field):
            indices.add(int(match[1]))
    for index in sorted(indices - {bill["index"] for bill in defaults}):
        names.append(f"Bill {index + 1}")
        defaults.append(dict(index=index, card=False, spending=True, midmonth=False,
                             include=True, carry=False, excludeFrom=None))
    return names, defaults


def bill_indices(connection):
    """Validate edits against this household inside the revision-checked write transaction."""
    snapshot = finance_db.read_monthly(connection.connection.driver_connection) or dict(remaining=[], history={})
    _, defaults = _bill_defaults(connection, snapshot)
    return {bill["index"] for bill in defaults}


def _cash_balances(connection):
    """Combine the latest known amounts for selected spending accounts on each balance date."""
    spending = set(connection.scalars(select(PlanAccount.id).where(
        PlanAccount.spending == 1, PlanAccount.archived == 0
    )))
    if not spending:
        db = connection.connection.driver_connection
        return False, dict(db.execute("SELECT date, amount_cents FROM balances ORDER BY date"))
    amounts, balances = {}, {}
    dated = select(AccountBalance.account_id, AccountBalance.as_of, AccountBalance.amount_cents).where(
        AccountBalance.account_id.in_(spending)
    ).order_by(AccountBalance.as_of, AccountBalance.source == "opening", AccountBalance.source)
    for account, date, amount in connection.execute(dated):
        amounts[account] = amount
        if amounts.keys() == spending:
            balances[date] = sum(amounts.values())
    return True, balances


def planner_snapshot(connection):
    """Project dated obligations and legacy imports without modifying the stored records."""
    db = connection.connection.driver_connection
    snapshot = finance_db.read_monthly(db) or dict(asOf="", cash=None, reserve=None,
                                                   remaining=[], history={})
    household = connection.execute(select(Household.first_month, Household.reserve_cents)).one_or_none()
    if household and household.reserve_cents is not None:
        snapshot["reserve"] = household.reserve_cents
    initial_month = household.first_month if household and household.reserve_cents is not None else None
    names, defaults = _bill_defaults(connection, snapshot, initial_month)
    snapshot.update(names=names, billDefaults=defaults, billMonths={}, contributions={})
    snapshot["spendingCash"], snapshot["balances"] = _cash_balances(connection)
    occurrences = select(BillMonth.month, func.coalesce(Bill.legacy_index, Bill.position),
                         BillMonth.amount_cents, BillMonth.remaining_cents, BillMonth.due,
                         BillMonth.awaiting_statement).join(Bill).order_by(BillMonth.month, Bill.position)
    for month, index, amount, remaining, due, awaiting in connection.execute(occurrences):
        snapshot["billMonths"].setdefault(month, {})[index] = dict(
            amount=amount, remaining=remaining, due=due, awaitingStatement=bool(awaiting))
    contributions = select(Contribution.id, Contribution.name, Contribution.due,
                           Contribution.remaining_cents, PlanAccount.spending).join(
        PlanAccount, PlanAccount.id == Contribution.source_id
    ).order_by(Contribution.due, Contribution.id)
    for identifier, name, due, remaining, spending in connection.execute(contributions):
        snapshot["contributions"].setdefault(due[:7], []).append(
            dict(id=identifier, name=name, due=due, remaining=remaining, spending=bool(spending)))
    months = set(snapshot["history"]) | set(snapshot["billMonths"]) | set(snapshot["contributions"])
    months.update(connection.scalars(select(MonthlyPlan.month)))
    if household and household.first_month:
        months.add(household.first_month)
    snapshot["initialMonth"] = initial_month
    snapshot["firstMonth"] = min(months, default="2000-01")
    payments = db.execute("SELECT paid_through FROM monthly_payments").fetchone()
    snapshot["paidThrough"] = payments[0] if payments else None
    snapshot["statements"] = []
    snapshot["skipped"] = db.execute("SELECT count(*) FROM statements WHERE card IS NULL").fetchone()[0]
    card_names = [name for name, bill in zip(names, defaults) if bill["card"]]
    for card, due, amount, index in db.execute("""
        SELECT DISTINCT COALESCE(bills.name, statements.card), due, amount_cents,
                        COALESCE(bills.legacy_index, bills.position)
        FROM statements LEFT JOIN bills ON bills.id=statements.bill_id
        WHERE statements.card IS NOT NULL ORDER BY due
    """):
        if index is None and card_names.count(card) > 1:
            snapshot["skipped"] += 1
            continue
        statement = dict(card=card, due=due, amount=amount)
        if index is not None:
            statement["billIndex"] = index
        snapshot["statements"].append(statement)
    return snapshot


def _account_mappings(connection, migrate):
    """Use the saved provider links, including multiple cards sharing one statement bill."""
    if not migrate:
        mappings = select(PlanAccount.provider, PlanAccount.last_four, Bill.name.label("card"),
                          Bill.id.label("bill_id")).outerjoin(
            StatementCard, StatementCard.account_id == PlanAccount.id
        ).outerjoin(Bill, Bill.id == StatementCard.bill_id).where(
            PlanAccount.provider.is_not(None), PlanAccount.last_four.is_not(None), PlanAccount.archived == 0
        )
        return connection.execute(mappings).mappings().all()

    # The legacy JSON migration runs the initial intake before it imports the profile.
    from settings import EXAMPLE_PATH, load_household
    profile = load_household()
    if profile == load_household(EXAMPLE_PATH):
        return []
    bills = profile["monthly"]["bills"]
    return [dict(provider=a["provider"], last_four=a["lastFour"],
                 card=bills[a["billIndex"]]["name"] if a.get("billIndex") is not None else None)
            for a in profile["accounts"]]


def bank_balances(folder, accounts):
    balances = {}
    endings = [account["last_four"] for account in accounts if account["provider"] == "scotia-bank"]
    paths = [path for ending in endings for path in folder.glob(f"Ultimate_Package_{ending}_*.csv")]
    for path in sorted(paths):
        with path.open(encoding="utf-8-sig", newline="") as source:
            # Newest first. The first row on a date is its closing balance.
            for row in csv.DictReader(source):
                date = dt.date.fromisoformat(row["Date"]).isoformat()
                balances.setdefault(date, minor_units(row["Balance"]))
    return dict(sorted(balances.items()))


def statement_accounts(text, accounts):
    """Match only explicit card identifiers, never digits from balances or dates."""
    markers = {"scotia-visa": ("Scotia Momentum", "Visa Infinite"),
               "bmo": ("BMO", "Mastercard"), "rogers": ("Rogers", "Mastercard")}
    providers = [provider for provider, words in markers.items() if all(word in text for word in words)]
    if len(providers) != 1:
        return []
    endings = set(re.findall(
        r"(?:[*Xx•●][*Xx•● -]{1,23}|(?<!\d)(?:\d{4}[ -]?){3}|"
        r"\b(?:card|account)\s*(?:number|no\.?|#|ending in)\s*[:#-]?\s*"
        r"(?!\d{4}[ -]+(?:\d{4}\b|[*Xx•●]{2,})))(\d{4})(?!\w)",
        text, re.I,
    ))
    matches = [account for account in accounts
               if account["provider"] == providers[0] and account["last_four"] in endings]
    if not matches or len(matches) != len(endings) or {row["last_four"] for row in matches} != endings:
        return []
    bills = {row.get("bill_id") or row["card"] for row in matches}
    if len(bills) != 1 or not all(row["card"] for row in matches):
        return []
    return matches


def statement_balance(text, accounts, *, include_matches=False):
    """Extract one obligation, optionally returning its matched card records for storage."""
    text = " ".join(text.split())
    matches = statement_accounts(text, accounts)
    if not matches:
        if include_matches:
            raise ValueError("Match one supported card bill using the provider and last four digits.")
        return None
    statement = _statement_amount(text, matches[0]["card"])
    if not include_matches:
        return statement
    if not statement:
        raise ValueError("Check the statement balance and payment due date.")
    return statement, matches


def _statement_amount(text, card):
    dates = re.findall(r"payment due date\s*:?\s*([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})\b", text, re.I)
    amounts = re.findall(
        r"(?:new balance|statement balance)\s*[:=]?\s*\$?\s*"
        r"((?:\d{1,11}|\d{1,3}(?:,\d{3}){1,3})\.\d{2})(?!\d)(\s*(?:cr\b|-))?", text, re.I,
    )
    if len(set(dates)) != 1 or len(set(amounts)) != 1 or amounts[0][1]:
        return None
    month, day, year = dates[0]
    try:
        date = dt.datetime.strptime(f"{month[:3]} {day} {year}", "%b %d %Y").date()
    except ValueError:
        return None
    amount = minor_units(amounts[0][0])
    if amount > 10**12:
        return None
    return dict(card=card, due=date.isoformat(), amount=amount)


def read_statement(path, accounts):
    """Read the first page of a text PDF and return the linked bill and its matching cards."""
    from pypdf import PdfReader

    try:
        with path.open("rb") as source:
            pdf = PdfReader(source)
            if pdf.is_encrypted:
                raise ValueError("Encrypted PDF")
            text = pdf.pages[0].extract_text()
    except Exception:
        raise ValueError("Choose a readable, unencrypted statement PDF.") from None
    return statement_balance(text, accounts, include_matches=True)


def planner_inputs(imports, connection=None, *, refresh=False, migrate=False):
    if connection is None:
        with finance_db.transaction() as connection:
            return planner_inputs(imports, connection)
    db = connection.connection.driver_connection
    accounts = _account_mappings(connection, migrate)
    balances = bank_balances(imports / "new-accounts", accounts)
    if refresh:
        db.executemany("INSERT OR REPLACE INTO balances VALUES (?, ?)", balances.items())
    statements = []
    skipped = 0
    for path in (imports / "statements").glob("*.pdf"):
        try:
            statement, matches = read_statement(path, accounts)
        except Exception as error:
            print(f"Could not read {path.name}: {type(error).__name__}")
            statement = None
        if refresh:
            if statement:
                db.execute("""
                    INSERT OR REPLACE INTO statements (source, card, due, amount_cents, bill_id)
                    VALUES (?, ?, ?, ?, ?)
                """, (path.name, statement["card"], statement["due"], statement["amount"],
                      matches[0].get("bill_id")))
            else:
                db.execute("INSERT OR IGNORE INTO statements(source) VALUES (?)", (path.name,))
        if statement:
            if statement not in statements:
                statements.append(statement)
        else:
            skipped += 1
    snapshot = planner_snapshot(connection)
    if not refresh:
        snapshot.update(balances=balances, statements=statements, skipped=skipped)
    return snapshot
