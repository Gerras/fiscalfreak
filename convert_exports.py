"""Convert the household's staged card and bank CSVs into analyzer inputs."""
import csv
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from analyze import EXPORT_RANGE, csv_amount, csv_date, csv_rows, load_file, norm
from settings import DATA_DIR, load_household


def account_for(accounts, provider, ending):
    matches = [account["id"] for account in accounts
               if account["provider"] == provider and account["last_four"] == ending]
    if not matches:
        raise ValueError(f"Unconfigured {provider} account")
    if len(matches) != 1:
        raise ValueError(f"Ambiguous {provider} account")
    return matches[0]


def card_row(account, date, posted, name, amount, payment_label):
    if posted < date:
        raise ValueError("Posting date precedes transaction date")
    kind = ""
    if name in ("payment received - thank you", "payment thank you"):
        if amount >= 0:
            raise ValueError("Expected a negative card payment")
        name, kind = payment_label, "transfer"
    return dict(account=account, date=date, merchant=name, amount=amount, kind=kind)


def bmo(reader, accounts, card_numbers):
    for row in reader:
        number = row["Card #"].strip("' ")
        if not re.fullmatch(r"\d{16}", number):
            raise ValueError("Unexpected BMO card")
        account = account_for(accounts, "bmo", number[-4:])
        card_numbers.add(number)
        if len(card_numbers) != 1:
            raise ValueError("Multiple BMO cards require distinct account IDs")
        date = csv_date(row["Transaction Date"], compact=True)
        posted = csv_date(row["Posting Date"], compact=True)
        yield card_row(account, date, posted,
                       norm(row["Description"]), csv_amount(row["Transaction Amount"]),
                       "BMO Mastercard payment")


def rogers(reader, accounts):
    for row in reader:
        card = row["Card Number"]
        if not re.fullmatch(r"\*{12}\d{4}", card):
            raise ValueError("Unexpected Rogers card")
        account = account_for(accounts, "rogers", card[-4:])
        if (row["Activity Type"], row["Activity Status"]) != ("TRANS", "APPROVED"):
            raise ValueError("Unrecognized Rogers transaction status")
        yield card_row(account, csv_date(row["Date"]), csv_date(row["Posted Date"]),
                       norm(row["Merchant Name"]), csv_amount(row["Amount"]),
                       "Rogers Mastercard payment")


def scotia_bank(reader, account_id, accounts, balances):
    visa_endings = {account["last_four"] for account in accounts
                    if account["provider"] == "scotia-visa"}
    rows = list(reader)
    ranges = {match.groups() for row in rows
              if (match := EXPORT_RANGE.search(row["Filter"]))}
    if len(ranges) != 1:
        raise ValueError("Expected a single bank export date range")
    start, end = map(csv_date, ranges.pop())
    previous = None
    previous_date = end
    for row in rows:
        date = csv_date(row["Date"])
        raw = csv_amount(row["Amount"])
        balance = csv_amount(row["Balance"])
        if not start <= date <= end:
            raise ValueError("Bank transaction outside the export range")
        if date > previous_date:
            raise ValueError("Expected newest bank transactions first")
        previous_date = date
        if not raw or row["Type of Transaction"] != ("Credit" if raw > 0 else "Debit"):
            raise ValueError("Unexpected bank debit or credit sign")
        if previous is not None and previous != balance:
            raise ValueError("Bank running balances do not reconcile")
        previous = balance - raw
        balances.setdefault(date.isoformat(), balance)
        description = norm(row["Description"])
        detail = norm(row["Sub-description"])
        name = f"{description} {detail}".strip()
        kind = ""
        if description == "payroll deposit" and raw > 0:
            name, kind = "Payroll", "income"
        elif description == "bill payment" and raw < 0 and detail.startswith("pc-bmo mastercard "):
            name, kind = "BMO Mastercard payment", "transfer"
        elif description == "bill payment" and raw < 0 and detail.startswith("pc-rogers bank mastercard "):
            name, kind = "Rogers Mastercard payment", "transfer"
        elif (description == "customer transfer dr." and raw < 0
              and re.fullmatch(r"pc to \d{16}", detail) and detail[-4:] in visa_endings):
            name, kind = "Scotia Visa payment", "transfer"
        elif description in ("deposit", "withdrawal", "customer transfer dr.") or raw > 0:
            kind = "review"
            if description == "customer transfer dr.":
                name = "Unidentified outgoing transfer"
        if description == "miscellaneous payment" and detail == "ebay commerce ca" and abs(raw) == 1:
            kind = "review"
        yield dict(account=account_id, date=date, merchant=name, amount=-raw,
                   kind=kind, coverage_start=start, coverage_end=end)


def export_reader(source):
    if source.readline().startswith("Following data is valid as of "):
        if source.readline().strip():
            raise ValueError("Unexpected BMO preamble")
    else:
        source.seek(0)
    return csv.DictReader(source, strict=True)


def read_export(path, reader, accounts, card_numbers):
    """Read a staged provider export using the caller's account mappings."""
    fields = set(reader.fieldnames or ())
    records = csv_rows(reader)
    balances = {}
    if {"Card #", "Transaction Date", "Posting Date", "Transaction Amount", "Description"} <= fields:
        rows = list(bmo(records, accounts, card_numbers))
    elif {"Card Number", "Date", "Posted Date", "Merchant Name", "Amount", "Activity Type", "Activity Status"} <= fields:
        rows = list(rogers(records, accounts))
    elif {"Filter", "Balance", "Date", "Amount", "Type of Transaction", "Description", "Sub-description"} <= fields:
        match = re.match(r"Ultimate_Package_(\d{4})_", path.name)
        if not match:
            raise ValueError("Unconfirmed bank account")
        account = account_for(accounts, "scotia-bank", match[1])
        rows = list(scotia_bank(records, account, accounts, balances.setdefault(account, {})))
    else:
        raise ValueError("Unsupported CSV headers")
    if not rows:
        raise ValueError("Empty export")
    return rows, balances


def convert(path, output, card_numbers):
    accounts = [dict(id=row["id"], provider=row["provider"], last_four=row["lastFour"])
                for row in load_household()["accounts"]]
    with path.open(encoding="utf-8-sig", newline="") as source:
        rows, _ = read_export(path, export_reader(source), accounts, card_numbers)
    with output.open("w", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(target, ["date", "account", "merchant", "amount", "status",
                                         "kind", "coverage_start", "coverage_end"])
        writer.writeheader()
        for row in rows:
            writer.writerow(dict(row, status="posted", amount=row["amount"] / 100))
    loaded, _ = load_file(output)
    if len(loaded) != len(rows) or any(a["amount"] != b["amount"] for a, b in zip(loaded, rows)):
        raise ValueError(f"Conversion mismatch: {path.name}")
    return len(rows)


if __name__ == "__main__":
    imports = DATA_DIR / "imports"
    card_numbers = set()
    with TemporaryDirectory(dir=imports) as staging:
        for source in sorted((imports / "new-accounts").glob("*.csv")):
            target = Path(staging) / ("converted-" + source.name)
            print(source.name, convert(source, target, card_numbers))
        for target in Path(staging).glob("*.csv"):
            target.replace(imports / target.name)
