"""Read a staged CSV against saved account mappings without touching household files."""
import csv
from pathlib import Path
import re

from analyze import CANONICAL_FIELDS, VISA_FIELDS, coverage_for, norm, read_ledger
from convert_exports import account_for, export_reader, read_export


def visa_account(accounts, number, seen):
    compact = re.sub(r"[ -]", "", number)
    if not re.fullmatch(r"[0-9Xx*]{0,12}[0-9]{4}", compact):
        raise ValueError("Unrecognized Scotiabank Visa card number")
    ending = compact[-4:]
    configured = account_for(accounts, "scotia-visa", ending)
    if seen.setdefault(configured, compact) != compact:
        raise ValueError("Ambiguous Scotiabank Visa card numbers")
    # Older native Visa imports used the full export key in the ledger. Preserve
    # that identity only when the saved provider mapping verifies the card.
    legacy = [row for row in accounts if row["id"].startswith("scotia-visa:")
              and row["id"].endswith(ending)]
    if not legacy:
        return configured
    if len(legacy) == 1 and legacy[0]["id"] == "scotia-visa:" + number:
        if legacy[0]["id"] == configured or not legacy[0]["provider"]:
            return legacy[0]["id"]
    raise ValueError("Ambiguous historical Scotiabank Visa account")


def read_csv(path: Path, accounts: list[dict], seen=None):
    """Return ledger rows, account coverage, explicit range flag and daily closing balances."""
    # Only successful files contribute card identities to the rest of the batch.
    cards = dict(seen or {})
    try:
        with path.open(encoding="utf-8-sig", newline="") as source:
            reader = export_reader(source)
            fields = set(reader.fieldnames or ())
            if VISA_FIELDS <= fields or CANONICAL_FIELDS <= fields:
                rows, coverage, explicit = read_ledger(
                    reader, path.name, lambda number: visa_account(accounts, number, cards)
                )
                if not coverage.keys() <= {account["id"] for account in accounts}:
                    raise ValueError("Unknown account ID in canonical CSV")
                balances = {}
            else:
                bmo_numbers = set()
                converted, balances = read_export(path, reader, accounts, bmo_numbers)
                if bmo_numbers:
                    number, = bmo_numbers
                    account = converted[0]["account"]
                    if cards.setdefault(account, number) != number:
                        raise ValueError("Ambiguous BMO card numbers")
                rows = [
                    dict(account=row["account"], date=row["date"].isoformat(),
                         description=norm(row["merchant"]), amount=row["amount"],
                         status="posted", kind=row["kind"], source=path.name)
                    for row in converted
                ]
                explicit = bool(balances)
                intervals = {row["account"]: {(row["coverage_start"], row["coverage_end"])}
                             for row in converted if "coverage_start" in row}
                coverage = coverage_for(rows, intervals)
            if not rows:
                raise ValueError("Empty CSV")
            if any(not row["description"] for row in rows):
                raise ValueError("Missing merchant description")
            if seen is not None:
                seen.update(cards)
            return rows, coverage, explicit, balances
    except UnicodeError:
        raise ValueError("Expected a UTF-8 CSV") from None
    except (csv.Error, ArithmeticError):
        raise ValueError("Invalid CSV or amount") from None
