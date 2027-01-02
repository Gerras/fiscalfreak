"""Queries for the paged views. All calculations use signed integer cents."""
import json
from math import ceil

import finance_db
from analyze import review_queues, spending_window
from .schemas import (
    DayMatch, ReviewItem, ReviewPage, SpendingSummary, SpendingTransaction, TransactionPage,
)


FIELDS = "id, date, merchant, description, category, account, amount_cents AS amount, kind, status"
SORT = {
    "date": "date", "merchant": "merchant COLLATE NOCASE", "category": "category COLLATE NOCASE",
    "account": "account COLLATE NOCASE", "amount": "amount_cents",
}
# Match the full ledger's stable order when adjacent pages split identical charges.
TIES = "date, account, description, amount_cents, id"


def page_info(query, count):
    pages = ceil(count / query.page_size)
    return dict(page=min(query.page, max(1, pages)), page_size=query.page_size,
                total_count=count, total_pages=pages)


def spending_scope(db, filters):
    start, end, pending = spending_window(db, filters.period)
    where = "date BETWEEN :start AND :end AND kind IN ('expense', 'refund')"
    if not pending:
        where += " AND status = 'posted'"
    params = dict(start=start.isoformat(), end=end.isoformat(), account=filters.account,
                  category=filters.category, merchant=filters.merchant, day=filters.day,
                  search=filters.search.strip().casefold())
    # instr treats %, _ and punctuation as literal text, matching the search box.
    if params["search"]:
        db.create_function("casefold", 1, str.casefold, deterministic=True)
    return where, params


def filtered(where, params, *fields):
    if params["account"]:
        where += " AND account = :account"
    if params["search"]:
        where += " AND (instr(casefold(merchant), :search) OR instr(casefold(description), :search))"
    for field in fields:
        if params[field]:
            column = "date" if field == "day" else field
            where += f" AND {column} = :{field}"
    return where


def transaction_page(db, query):
    base, params = spending_scope(db, query)
    where = filtered(base, params, "day", "category", "merchant")
    count, total = db.execute(
        f"SELECT COUNT(*), COALESCE(SUM(amount_cents), 0) FROM transactions WHERE {where}", params
    ).fetchone()
    page = page_info(query, count)
    direction = "DESC" if query.sort_direction == "desc" else "ASC"
    params.update(limit=query.page_size, offset=(page["page"] - 1) * query.page_size)
    rows = db.execute(
        f"SELECT {FIELDS} FROM transactions WHERE {where} "
        f"ORDER BY {SORT[query.sort_by]} {direction}, {TIES} LIMIT :limit OFFSET :offset", params
    )
    return TransactionPage(**page, filtered_net_cents=total,
                           items=[SpendingTransaction(**row) for row in rows])


def spending_summary(db, filters):
    base, params = spending_scope(db, filters)
    daily = {}
    count = 0
    for date, total, occurrences in db.execute(
        f"SELECT date, SUM(amount_cents), COUNT(*) FROM transactions WHERE {base} GROUP BY date", params
    ):
        daily[date] = total
        count += occurrences
    largest = db.execute(
        f"SELECT {FIELDS} FROM transactions WHERE {base} AND kind = 'expense' "
        f"ORDER BY amount_cents DESC, {TIES} LIMIT 1", params
    ).fetchone()
    accounts = db.execute(f"SELECT DISTINCT account FROM transactions WHERE {base} ORDER BY account", params)

    def amounts(field, other):
        # Each list ignores its own selection, so the user can switch to another match.
        where = filtered(base, params, "day", other)
        return dict(db.execute(
            f"SELECT {field}, SUM(amount_cents) FROM transactions WHERE {where} GROUP BY {field}", params
        ))

    # A new day can invalidate one or both selections, even if the current page has no rows.
    matches = {}
    if filters.category or filters.merchant:
        where = filtered(base, params)
        rows = db.execute(
            f"""SELECT date, MAX(category = :category), MAX(merchant = :merchant),
                       MAX(category = :category AND merchant = :merchant)
                FROM transactions WHERE {where} GROUP BY date""", params)
        for date, category, merchant, both in rows:
            matches[date] = DayMatch(category=bool(category), merchant=bool(merchant), both=bool(both))

    return SpendingSummary(
        period=filters.period, daily=daily, transaction_count=count,
        largest=SpendingTransaction(**largest) if largest else None,
        accounts=[row[0] for row in accounts], day_matches=matches,
        categories=amounts("category", "merchant"), merchants=amounts("merchant", "category"),
    )


def review_page(db, query):
    # The stored review_reason predates changes to the recurring list and pending policy.
    # Stream only the fields needed for live flags, then page the matching IDs in SQLite.
    options = finance_db.read_report_options(db)
    rows = db.execute("""
        SELECT id, date, merchant, category, amount_cents AS amount, status, kind,
               classification_note, duplicate_flag
        FROM transactions ORDER BY date
    """)
    attention, pending = review_queues(map(dict, rows), finance_db.read_rules(db, 'recurring'), options)
    flags = attention if query.queue == 'attention' else pending
    page = page_info(query, len(flags))
    sort = {
        'date': 't.date', 'amount': 't.amount_cents',
        'account': "COALESCE(NULLIF(a.name, ''), t.account) COLLATE NOCASE",
        'description': 't.description COLLATE NOCASE',
        'review_reason': "COALESCE(NULLIF(f.value, ''), 'Pending') COLLATE NOCASE",
    }[query.sort_by]
    direction = 'DESC' if query.sort_direction == 'desc' else 'ASC'
    result = db.execute(f"""
        SELECT t.id, t.date, COALESCE(NULLIF(a.name, ''), t.account) AS account,
               t.description, t.amount_cents AS amount,
               COALESCE(NULLIF(f.value, ''), 'Pending') AS review_reason
        FROM json_each(?) AS f JOIN transactions AS t ON t.id = f.key
        LEFT JOIN plan_accounts AS a ON a.id = t.account
        ORDER BY {sort} {direction}, t.date DESC, t.account DESC, t.description DESC,
                 t.amount_cents DESC, t.id DESC
        LIMIT ? OFFSET ?
    """, (json.dumps(flags), query.page_size, (page['page'] - 1) * query.page_size))
    return ReviewPage(**page, attention_count=len(attention), pending_count=len(pending),
                      items=[ReviewItem(**row) for row in result])
