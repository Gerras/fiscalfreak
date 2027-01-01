"""Serve the built dashboard with a disposable, synthetic SQLite store."""
import os
from pathlib import Path
import socket
import sys
from threading import Thread

import uvicorn


def seed(connection):
    """Use the production importer for one complete month with a second page of purchases."""
    from analyze import classify, ingest, summary
    import finance_db

    db = connection.connection.driver_connection
    source = finance_db.DATA_DIR / "purchases.csv"
    purchases = [
        f"2024-01-{day:02},demo,Market {day:02},{day},posted,expense"
        for day in range(1, 13)
    ]
    purchases.append("2024-01-31,demo,Video Club,15,posted,expense")
    source.write_text(
        "date,account,merchant,amount,status,kind\n" + "\n".join(purchases), encoding="utf-8"
    )
    rules = [
        dict(pattern="market", category="Groceries", merchant="Corner Shop"),
        dict(pattern="video", category="Subscriptions", merchant="Video Club"),
    ]
    recurring = [
        dict(name="Video Club", category="Subscriptions", frequency="monthly",
             status="active", amount=15),
        dict(name="Old Radio", category="Subscriptions", frequency="monthly",
             status="cancelled", amount=5, review_after="2023-12-01"),
    ]
    rows, coverage = ingest([source], db)
    for row in rows:
        classify(row, rules)
    summary(rows, coverage, finance_db.ReportOptions(), recurring)
    finance_db.save_transactions(db, rows)
    finance_db.write_rules(connection, "merchants", rules)
    finance_db.write_rules(connection, "recurring", recurring)

    labels = ["Card A", "Rent", "Utilities", "Internet", "Phone", "Card B", "Card C",
              "Insurance", "Transport"]
    db.executemany("""
        INSERT INTO bills(id, position, legacy_index, name, midmonth, included, carry)
        VALUES (?, ?, ?, ?, ?, 1, 0)
    """, ((name, i, i, name, i < 7) for i, name in enumerate(labels)))
    bills = [0, 120000, 0, 0, 0, 0, 0, 0, 0]
    finance_db.write_monthly(db, dict(
        asOf="2024-01-15", cash=250000, reserve=50000, remaining=bills,
        history={"2024-01": bills + [sum(bills)]},
    ))
    finance_db.write_plan(db, None, 1, {
        "accounts": [{"name": "Demo savings", "amount": 100000}], "allocations": [],
    })


def seed_imports(connection):
    """Finish a fictional household with a mapped bank account and a card awaiting its statement."""
    from backend.finish import finish_plan
    from backend.onboarding import save_draft
    from backend.schemas import DraftUpdate, FinishRequest, OnboardingDraft

    draft = OnboardingDraft(
        household=dict(name="Maple House", firstMonth="2027-03", cycleDay=""),
        accounts=[
            dict(id="bank", name="Everyday", kind="chequing", provider="scotia-bank", lastFour="5678",
                 spending=True, balance="3000", balanceDate="2027-03-10", institution="",
                 closingDay="", dueDay=""),
            dict(id="visa", name="Visa", kind="card", provider="scotia-visa", lastFour="1234",
                 spending=False, balance="", balanceDate="", institution="", closingDay="", dueDay=""),
        ],
        bills=dict(answer="listed", rows=[dict(
            id="statement", name="Visa", fundingId="bank", cardIds=["visa"], awaitingStatement=True,
            amount="", remaining="", frequency="", due="", estimated=False,
        )]),
        income=dict(answer="none"), services=dict(answer="none"),
        savings=dict(existing="none", answer="none", reserve="0"),
    )
    saved = save_draft(connection, DraftUpdate(page="review", revision=0, draft=draft))
    finish_plan(connection, FinishRequest(revision=saved.revision, acknowledged=True))


def seed_legacy(connection):
    """A completed import with original account IDs, a retired slot and a linked statement."""
    import finance_db

    db = connection.connection.driver_connection
    db.executescript("""
        INSERT INTO household (id, state, name, first_month, reserve_cents)
            VALUES (1, 'established', 'Maple House', '2027-03', 50000);
        INSERT INTO accounts VALUES ('bank:****5678'), ('visa:****1234');
        INSERT INTO plan_accounts (id, position, name, kind, spending) VALUES
            ('bank:****5678', 0, 'Everyday', 'chequing', 1),
            ('visa:****1234', 1, 'Maple Visa', 'card', 0);
        INSERT INTO account_balances VALUES ('bank:****5678', '2027-03-10', 'opening', 300000);
        INSERT INTO bills (id, position, legacy_index, name, funding_id, included, carry, exclude_from)
            VALUES ('old', 0, 0, 'Old club', NULL, 1, 1, '2027-03'),
                   ('statement', 1, 1, 'Visa', 'bank:****5678', 1, 0, NULL);
        INSERT INTO statement_cards VALUES ('visa:****1234', 'statement');
        INSERT INTO bill_months VALUES ('2027-03', 'statement', 30000, 12000, '2027-03-17', 0);
        INSERT INTO monthly_payments VALUES (1, '2027-02', 'Confirmed');
    """)
    finance_db.write_monthly(db, dict(
        asOf="2027-02-28", cash=250000, reserve=50000, remaining=[0, 0],
        history={"2027-02": [2500, 20000, 22500]},
    ))


def create_app(folder, mode):
    """Bypass .env and local profiles before importing any financial modules."""
    if mode not in ("seeded", "imports", "legacy", "empty"):
        raise ValueError("Unexpected E2E mode")
    root = Path(__file__).resolve().parents[2]
    if not folder.name.startswith("fiscalfreak-e2e-") or not folder.is_dir() or any(folder.iterdir()):
        raise ValueError("Expected an empty, dedicated E2E data directory")
    if not (root / "frontend/dist/index.html").is_file():
        raise FileNotFoundError("Build the frontend before running Playwright")
    sys.path.insert(0, str(root))
    os.environ.pop("FINANCE_SCHEMA_ONLY", None)
    os.environ.update(FINANCE_TEST_MODE="1", DATA_DIR=str(folder),
                      FINANCE_PROFILE=str(folder / "household.local.json"))
    import settings

    settings.HOUSEHOLD_PATH.write_bytes(settings.EXAMPLE_PATH.read_bytes())
    import finance_db

    if finance_db.DB != folder / "finance.db" or settings.HOUSEHOLD_PATH != folder / "household.local.json":
        raise RuntimeError("Unexpected E2E data or profile path")
    from backend.main import app

    finance_db.initialize("init")
    # Allow a restored profile to be installed in this disposable directory.
    settings.HOUSEHOLD_PATH.unlink()
    with finance_db.transaction(write=mode != "empty") as connection:
        if mode == "seeded":
            seed(connection)
        elif mode == "imports":
            seed_imports(connection)
        elif mode == "legacy":
            seed_legacy(connection)
        elif not finance_db.is_pristine(connection.connection.driver_connection):
            raise RuntimeError("Expected a pristine E2E database")
    return app


class TestServer(uvicorn.Server):
    """Announce the bound port only after Uvicorn is accepting connections."""

    async def startup(self, sockets=None):
        await super().startup(sockets=sockets)
        if self.started:
            print(sockets[0].getsockname()[1], flush=True)


def main():
    app = create_app(Path(sys.argv[1]).resolve(strict=True), sys.argv[2])
    server = TestServer(uvicorn.Config(
        app, host="127.0.0.1", port=0, proxy_headers=False, log_level="warning",
    ))

    def stop_on_disconnect():
        """Stop when the Playwright worker closes its pipe, including on worker failure."""
        sys.stdin.buffer.read()
        server.should_exit = True

    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        Thread(target=stop_on_disconnect, daemon=True).start()
        server.run(sockets=[listener])


if __name__ == "__main__":
    main()
