"""Preview and commit household exports with the same account and file checks."""
from contextlib import ExitStack
from dataclasses import dataclass
from hashlib import sha256
import json
from ntpath import isreserved
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryDirectory

from fastapi import HTTPException

import analyze
import finance_db
from monthly import read_statement
from .import_csv import read_csv
from .schemas import ImportFile, ImportPreview, ImportResult

MAX_FILES = 20
MAX_FILE_BYTES = 8 * 1024 * 1024
MAX_BATCH_BYTES = 32 * 1024 * 1024
MAX_REQUEST_BYTES = MAX_BATCH_BYTES + 1024 * 1024


@dataclass
class ParsedCsv:
    path: Path
    rows: list[dict]
    coverage: dict
    balances: dict


@dataclass
class ParsedStatement:
    path: Path
    bill_id: str
    details: dict


def account_label(account):
    name = account["name"] or account["provider"] or "Account"
    ending = account["last_four"]
    if not ending and account["id"].startswith("scotia-visa:"):
        name = "Scotiabank Visa"
        ending = account["id"][-4:]
    return f"{name} •••• {ending}" if ending else name


def file_error(name, message):
    return ImportFile(name=name, status="error", accounts=[], rows=0, start=None,
                      end=None, explicit=False, error=message)


def safe_filename(name):
    return (name.isprintable() and len(name.encode()) <= 240 and not isreserved(name)
            and "/" not in name and "\\" not in name)


def prepare_statement(path, source, accounts, statements):
    """Allow one statement per bill and due month, including shared-card statements."""
    details, matches = read_statement(path, accounts)
    bill_id = matches[0]["bill_id"]
    due = details["due"]
    duplicate = False
    for stored, bill, card, previous_due, amount in statements:
        if stored == source and bill != bill_id:
            raise ValueError("This PDF was already matched to a different bill.")
        if not previous_due or previous_due[:7] != due[:7]:
            continue
        if bill is None and card == details["card"]:
            if any(row["card"] == card and row["bill_id"] != bill_id for row in accounts):
                raise ValueError("A saved statement has an ambiguous bill name.")
        elif bill != bill_id:
            continue
        if previous_due != due or amount != details["amount"]:
            raise ValueError("Statements disagree on the balance or due date for this bill and month.")
        duplicate = True
    preview = ImportFile(
        name=path.name, status="duplicate" if duplicate else "ready",
        accounts=[account_label(row) for row in matches], rows=0, start=None, end=None,
        explicit=False, error=None, statement=details,
    )
    if duplicate:
        return preview, None
    statements.append((source, bill_id, details["card"], due, details["amount"]))
    return preview, ParsedStatement(path, bill_id, details)


def prepare(db, files, folder):
    """Bind the preview to the selected bytes and the household state used for matching."""
    if sum(file.size for file in files) > MAX_BATCH_BYTES:
        raise HTTPException(400, "Choose up to 32 MiB of files at a time.")
    household = db.execute("SELECT state, plan_revision FROM household").fetchone()
    accounts = [dict(row) for row in db.execute("""
        SELECT a.id, a.name, provider, last_four, kind, spending, bill_id, bills.name AS card
        FROM plan_accounts a LEFT JOIN statement_cards ON a.id=account_id
        LEFT JOIN bills ON bills.id=bill_id WHERE archived=0 ORDER BY a.id
    """)]
    if not household or household["state"] != "established" or not accounts:
        raise HTTPException(409, "Set up household accounts before importing files.")
    labels = {row["id"]: account_label(row) for row in accounts}
    known = {}
    for source, account in db.execute("""
        SELECT DISTINCT name, account FROM exports LEFT JOIN coverage ON name=source ORDER BY name, account
    """):
        known.setdefault(source, []).append(account)
    saved = [tuple(row) for row in db.execute("SELECT * FROM account_balances ORDER BY account_id, as_of, source")]
    statements = [tuple(row) for row in db.execute("""
        SELECT source, bill_id, card, due, amount_cents FROM statements ORDER BY source
    """)]
    selections, previews, csvs, pdfs = [], [], {}, {}
    stored = list(known.items())
    saved_statements = list(statements)
    balances = {}
    seen = {}
    for index, file in enumerate(files):
        name = file.filename or ""
        content = file.file.read()
        extension = Path(name).suffix.lower()
        source = f"upload-{sha256(content).hexdigest()}{extension}"
        selections.append((name, source))
        if not safe_filename(name):
            previews.append(file_error("Invalid filename", "Choose a file with a valid filename."))
            continue
        if extension not in (".csv", ".pdf"):
            previews.append(file_error(name, "Choose a CSV or PDF file."))
            continue
        if not content or len(content) > MAX_FILE_BYTES:
            previews.append(file_error(name, "Choose a nonempty file of 8 MiB or less."))
            continue
        path = folder / str(index) / name
        path.parent.mkdir()
        path.write_bytes(content)
        try:
            if extension == ".pdf":
                preview, statement = prepare_statement(path, source, accounts, statements)
                previews.append(preview)
                if statement:
                    pdfs[source] = statement
                continue
            rows, coverage, explicit, dated = read_csv(path, accounts, seen)
            if source in known and sorted(coverage) != known[source]:
                raise ValueError("This file was already matched to a different account.")
            for account, amounts in dated.items():
                if any(balances.get((account, day), value) != value for day, value in amounts.items()):
                    raise ValueError("Selected files disagree on the closing balance for the same date.")
        except ValueError as error:
            previews.append(file_error(name, str(error)))
            continue
        for account, amounts in dated.items():
            balances.update({(account, day): amount for day, amount in amounts.items()})
        duplicate = source in known
        if not duplicate:
            csvs[source] = ParsedCsv(path, rows, coverage, dated)
            known[source] = sorted(coverage)
        intervals = [period for dates in coverage.values() for period in dates]
        previews.append(ImportFile(
            name=name, status="duplicate" if duplicate else "ready", accounts=[labels[key] for key in coverage],
            rows=len(rows), start=min(start for start, _ in intervals).isoformat(),
            end=max(end for _, end in intervals).isoformat(), explicit=explicit, error=None,
        ))
    state = [tuple(household), accounts, saved, stored, saved_statements, selections]
    if pdfs or any(file.statement for file in previews):
        state.extend([tuple(row) for row in db.execute("SELECT * FROM bill_months ORDER BY month, bill_id")])
        state.append(finance_db.read_plans(db))
    token = sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()
    return ImportPreview(token=token, files=previews), csvs, pdfs


def preview_imports(files):
    with TemporaryDirectory() as folder, finance_db.session() as db:
        preview, _, _ = prepare(db, files, Path(folder))
        return preview


def save_balances(db, pending):
    """Retain existing dates, including manual amounts, and fill missing bank evidence."""
    legacy = db.execute("""
        SELECT id FROM plan_accounts
        WHERE provider='scotia-bank' AND archived=0 AND spending IS NULL
    """).fetchall()
    for file in pending.values():
        for account, amounts in file.balances.items():
            db.executemany("""
                INSERT INTO account_balances (account_id, as_of, source, amount_cents)
                SELECT ?, ?, 'bank-import', ?
                WHERE NOT EXISTS (SELECT 1 FROM account_balances WHERE account_id=? AND as_of=?)
            """, ((account, day, amount, account, day) for day, amount in amounts.items()))
            if len(legacy) == 1 and account == legacy[0][0]:
                db.executemany("INSERT OR IGNORE INTO balances VALUES (?, ?)", amounts.items())


def preserve_originals(pending, cleanup):
    """Publish originals outside the CLI input glob. Remove only files created by this batch."""
    archive = finance_db.DATA_DIR / "imports" / "dashboard"
    if not archive.exists():
        archive.mkdir()
        cleanup.callback(archive.rmdir)
    for source, file in pending.items():
        target = archive / source
        if target.exists() and target.stat().st_size == file.path.stat().st_size:
            if target.read_bytes() == file.path.read_bytes():
                continue
        with file.path.open("rb") as original, target.open("xb") as output:
            cleanup.callback(target.unlink)
            copyfileobj(original, output)


def commit_imports(files, token):
    with TemporaryDirectory(dir=finance_db.DATA_DIR) as folder, ExitStack() as cleanup:
        with finance_db.session(write=True) as db:
            preview, csvs, pdfs = prepare(db, files, Path(folder))
            if preview.token != token:
                raise HTTPException(409, "This selection or household changed. Preview the files again.")
            if any(file.error for file in preview.files):
                raise HTTPException(400, "Remove the files with errors before importing.")
            if csvs or pdfs:
                finance_db.backup()
            if csvs:
                for source, file in csvs.items():
                    finance_db.store_export(db, source, file.rows, file.coverage)
                try:
                    analyze.reconcile(db, [])
                except ValueError:
                    raise HTTPException(400, "The new rows conflict with existing transactions.") from None
                save_balances(db, csvs)
            for source, file in pdfs.items():
                db.execute("""
                    INSERT INTO statements (source, card, due, amount_cents, bill_id)
                    VALUES (?, ?, ?, ?, ?)
                """, (source, file.details["card"], file.details["due"], file.details["amount"], file.bill_id))
            if csvs or pdfs:
                preserve_originals(csvs | pdfs, cleanup)
            report, _, _ = analyze.read_report(db)
        cleanup.pop_all()
    return ImportResult(imported=len(csvs), statements=len(pdfs), skipped=len(files) - len(csvs) - len(pdfs),
                        review=report["review_count"])
