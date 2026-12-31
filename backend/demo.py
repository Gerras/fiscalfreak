"""Build a read-only preview from bundled fixtures without opening household files."""
from datetime import date, timedelta

from analyze import cents, classify, is_spending_transaction, norm, summary
from finance_db import ReportOptions, demo_seed
from .schemas import SpendingTransaction


def demo_report():
    rules, accounts, demo = demo_seed()
    today = date.today()
    rows = []
    for index, entry in enumerate(demo["transactions"]):
        row = dict(
            id=f"demo-{index}",
            date=(today - timedelta(days=entry["daysAgo"])).isoformat(),
            account=accounts["ledger"][entry["account"]],
            description=norm(entry["merchant"]),
            amount=cents(entry["amount"]),
            kind=entry["kind"],
            status="posted",
            duplicate_flag="",
        )
        rows.append(classify(row, rules))
    report, _ = summary(rows, {}, ReportOptions(as_of=today), demo["recurring"])
    report["transactions"] = [
        {key: row[key] for key in SpendingTransaction.model_fields}
        for row in rows if is_spending_transaction(row, False)
    ]
    return report
