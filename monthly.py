"""Import the Monthly sheet snapshot and collect dated balances for the planner."""
import csv
import datetime as dt
import json
import re
import sys
from decimal import Decimal

import finance_db
from settings import load_household


def sheet_labels(profile):
    """Return the expected sheet labels in the household's saved bill order."""
    monthly = profile["monthly"]
    labels = [bill["sheetLabel"] for bill in monthly["bills"]]
    labels.extend([monthly["cashLabel"], monthly["reserveLabel"]])
    return [label.strip().lower() for label in labels]


def planner_defaults(profile=None):
    """Expose bill settings and the optional sheet link, omitting account identifiers."""
    if profile is None:
        profile = load_household()
    sheet = profile["googleSheets"]
    monthly = profile["monthly"]
    document, tab = sheet["documentId"], sheet["monthlyTabId"]
    url = f"https://docs.google.com/spreadsheets/d/{document}/edit?gid={tab}#gid={tab}" if document else None
    cards = {account.get("billIndex") for account in profile["accounts"]}
    defaults = [
        dict(card=i in cards, midmonth=bill["midmonth"], include=bill["include"],
             carry=bill["carry"], excludeFrom=bill.get("excludeFrom"))
        for i, bill in enumerate(monthly["bills"])
    ]
    names = [bill["name"] for bill in monthly["bills"]]
    return dict(names=names, billDefaults=defaults, firstMonth=monthly["firstMonth"], sheetUrl=url)


def minor_units(value):
    if value in (None, ""):
        return None
    return int(round(Decimal(str(value).replace(",", "").replace("$", "")) * 100))


def import_sheet(rows, as_of, *, profile=None):
    """Read unformatted A1 through the last month in row 14, including serial dates."""
    if profile is None:
        profile = load_household()
    if [row[0].strip().lower() for row in rows[1:12]] != sheet_labels(profile):
        raise ValueError("Monthly sheet rows changed. Check the labels before refreshing.")
    history = {}
    for index, serial in enumerate(rows[0][3:], 3):
        if not serial:
            continue
        month = dt.date(1899, 12, 30) + dt.timedelta(days=int(serial))
        values = [minor_units(row[index]) if index < len(row) else None for row in rows[1:11]]
        if any(value is not None for value in values):
            history[month.strftime("%Y-%m")] = values
    current = [minor_units(row[1]) if len(row) > 1 else None for row in rows[1:12]]
    remaining = current[:9]
    cash, reserve = current[9:]
    if cash is not None and reserve is not None:
        due = [amount or 0 for amount in remaining]
        midmonth = sum(amount for amount, bill in zip(due, profile["monthly"]["bills"]) if bill["midmonth"])
        if (cash - reserve - sum(due) != minor_units(rows[12][1])
                or cash - reserve - midmonth != minor_units(rows[13][1])):
            raise ValueError("Monthly formulas changed. Check both cash calculations.")
    return dict(asOf=as_of.isoformat(), cash=cash, reserve=reserve, remaining=remaining,
                history=history)


def bank_balances(folder, profile=None):
    if profile is None:
        profile = load_household()
    balances = {}
    endings = [account["lastFour"] for account in profile["accounts"] if account["provider"] == "scotia-bank"]
    paths = [path for ending in endings for path in folder.glob(f"Ultimate_Package_{ending}_*.csv")]
    for path in sorted(paths):
        with path.open(encoding="utf-8-sig", newline="") as source:
            # Newest first. The first row on a date is its closing balance.
            for row in csv.DictReader(source):
                date = dt.date.fromisoformat(row["Date"]).isoformat()
                balances.setdefault(date, minor_units(row["Balance"]))
    return dict(sorted(balances.items()))


def statement_balance(text, *, profile=None):
    if profile is None:
        profile = load_household()
    text = " ".join(text.split())
    markers = {"scotia-visa": ("Scotia Momentum", "Visa Infinite"),
               "bmo": ("BMO", "Mastercard"), "rogers": ("Rogers", "Mastercard")}
    matches = {
        account["billIndex"] for account in profile["accounts"]
        if account.get("billIndex") is not None and account["provider"] in markers
        and all(marker in text for marker in markers[account["provider"]])
        and account["lastFour"] in text
    }
    if len(matches) != 1:
        return None
    card = profile["monthly"]["bills"][matches.pop()]["name"]
    due = re.search(r"payment due date\s*:?\s*([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})", text, re.I)
    amount = re.search(r"(?:new balance|statement balance)[^\d$-]{0,8}\$?([\d,]+\.\d{2})(?!\d)", text, re.I)
    if not due or not amount or re.match(r"\s*(?:cr\b|-)", text[amount.end():], re.I):
        return None
    date = dt.datetime.strptime(f"{due[1][:3]} {due[2]} {due[3]}", "%b %d %Y").date()
    return dict(card=card, due=date.isoformat(), amount=minor_units(amount[1]))


def planner_snapshot(db, *, profile=None):
    """Use the last intake or a blank plan that can be edited before a sheet import."""
    if profile is None:
        profile = load_household()
    snapshot = finance_db.read_monthly(db)
    if snapshot is None:
        snapshot = dict(asOf="", cash=None, reserve=None,
                        remaining=[None] * len(profile["monthly"]["bills"]), history={})
    snapshot.update(planner_defaults(profile))
    payments = db.execute("SELECT paid_through FROM monthly_payments").fetchone()
    snapshot["paidThrough"] = payments[0] if payments else None
    snapshot["balances"] = dict(db.execute("SELECT date, amount_cents FROM balances ORDER BY date"))
    snapshot["statements"] = [
        dict(card=card, due=due, amount=amount)
        for card, due, amount in db.execute(
            "SELECT DISTINCT card, due, amount_cents FROM statements WHERE card IS NOT NULL ORDER BY due"
        )
    ]
    snapshot["skipped"] = db.execute("SELECT count(*) FROM statements WHERE card IS NULL").fetchone()[0]
    return snapshot


def planner_inputs(imports, db=None, *, refresh=False):
    if db is None:
        with finance_db.session() as connection:
            return planner_inputs(imports, connection)
    profile = load_household()
    snapshot = planner_snapshot(db, profile=profile)
    balances = bank_balances(imports / "new-accounts", profile)
    if refresh:
        db.executemany("INSERT OR REPLACE INTO balances VALUES (?, ?)", balances.items())
        balances = dict(db.execute("SELECT date, amount_cents FROM balances ORDER BY date"))
    snapshot["balances"] = balances
    statements = []
    skipped = 0
    for path in (imports / "statements").glob("*.pdf"):
        try:
            from pypdf import PdfReader
            statement = statement_balance(PdfReader(path).pages[0].extract_text(), profile=profile)
        except Exception as error:
            print(f"Could not read {path.name}: {type(error).__name__}")
            statement = None
        if refresh:
            if statement:
                db.execute("INSERT OR REPLACE INTO statements VALUES (?, ?, ?, ?)",
                           (path.name, statement["card"], statement["due"], statement["amount"]))
            else:
                db.execute("INSERT OR IGNORE INTO statements(source) VALUES (?)", (path.name,))
        if statement:
            if statement not in statements:
                statements.append(statement)
        else:
            skipped += 1
    if refresh:
        return planner_snapshot(db, profile=profile)
    snapshot["statements"] = statements
    snapshot["skipped"] = skipped
    return snapshot


if __name__ == "__main__":
    snapshot = import_sheet(json.load(sys.stdin), dt.date.fromisoformat(sys.argv[1]))
    with finance_db.session(write=True, snapshot=True) as db:
        current = finance_db.read_monthly(db)
        if current and current["asOf"] > snapshot["asOf"]:
            raise ValueError("Monthly sheet is older than the saved snapshot")
        finance_db.write_monthly(db, snapshot)
    print(f"Imported {len(snapshot['history'])} months through {snapshot['asOf']}")
