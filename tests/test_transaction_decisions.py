import re

import pytest

import analyze
import finance_db


def test_exact_description_rule_normalizes_whitespace_and_case_but_keeps_digits_and_punctuation():
    pattern = analyze.exact_description_pattern("  Shop\t #12 (A+B).  ")
    assert re.search(pattern, "shop #12 (a+b).", re.I)
    for other in ("shop #13 (a+b).", "shop #12 (a+b)!", "shop #12 (ab).",
                  "new shop #12 (a+b).", "shop #12 (a+b). extra"):
        assert not re.search(pattern, other, re.I)


def test_one_decision_survives_overlap_and_takes_priority_over_ordered_rules(household_db, tmp_path):
    first = tmp_path / "first.csv"
    second = tmp_path / "overlap.csv"
    header = "date,account,merchant,amount,status,kind\n"
    charge = "2027-01-09,card,Shop #12,8.00,posted,expense\n"
    other = "2027-01-10,card,Shop #12,5.00,posted,expense\n"
    first.write_text(header + charge + other.replace("posted", "pending"), encoding="utf-8")
    second.write_text(header + charge + other, encoding="utf-8")
    with finance_db.transaction(write=True) as connection:
        db = connection.connection.driver_connection
        finance_db.write_rules(connection, "merchants", [
            dict(pattern=analyze.exact_description_pattern("SHOP #12"), category="Groceries",
                 merchant="Shop", amount=5, review_reason="Verify"),
            dict(pattern="shop", category="Other"),
        ])
        rows, _, _ = analyze.reconcile(db, [first])
        transaction_id = rows[0]["id"]
        assert finance_db.save_decision(connection, transaction_id, merchant="Card payment",
                                        category="Transfers", kind="transfer", revision=0) == 1

    with finance_db.session(write=True) as db:
        analyze.reconcile(db, [first, second])
    with finance_db.session() as db:
        report, review, rows = analyze.read_report(db, with_sources=True)
        assert rows[0]["id"] == transaction_id
        assert rows[0]["status"] == "posted"
        assert rows[0]["description"] == "shop #12"
        assert rows[0]["sources"] == "first.csv; overlap.csv"
        assert (rows[0]["merchant"], rows[0]["category"], rows[0]["kind"]) == (
            "Card payment", "Transfers", "transfer",
        )
        assert report["net"] == 500
        assert report["periods"]["2027-01"]["excluded"] == {"transfer": 800}
        assert report["periods"]["2027-01"]["groceries"] == {"Shop": 500}
        assert [(row["id"], row["review_reason"]) for row in review] == [(rows[1]["id"], "Verify")]
        assert [tuple(row) for row in db.execute("""
            SELECT status, kind FROM source_rows WHERE amount_cents=500 ORDER BY source
        """)] == [("pending", "expense"), ("posted", "expense")]
        assert [row[0] for row in db.execute("""
            SELECT kind FROM source_rows WHERE amount_cents=800 ORDER BY source
        """)] == ["expense", "expense"]


def test_pending_transaction_rejects_a_decision(household_db, tmp_path):
    path = tmp_path / "pending.csv"
    path.write_text("date,account,merchant,amount,status\n"
                    "2027-01-09,card,Unknown,8.00,pending\n", encoding="utf-8")
    with finance_db.transaction(write=True) as connection:
        rows, _, _ = analyze.reconcile(connection.connection.driver_connection, [path])
        with pytest.raises(ValueError, match="posted"):
            finance_db.save_decision(connection, rows[0]["id"], merchant="Cafe", category="Dining",
                                     kind="expense", revision=0)
    with finance_db.session() as db:
        assert not db.execute("SELECT 1 FROM transaction_decisions").fetchone()
        assert finance_db.read_transactions(db)[0]["category"] == "Uncategorized"


def test_rename_cannot_hide_a_charge_after_cancellation(household_db, tmp_path):
    path = tmp_path / "charge.csv"
    path.write_text("date,account,merchant,amount,status\n"
                    "2027-01-09,card,Video plan,12.00,posted\n", encoding="utf-8")
    with finance_db.transaction(write=True) as connection:
        db = connection.connection.driver_connection
        finance_db.write_rules(connection, "merchants", [
            dict(pattern="video plan", merchant="Example Video", category="Subscriptions"),
        ])
        finance_db.write_rules(connection, "recurring", [
            dict(name="Example Video", amount=12, frequency="monthly", status="cancelled",
                 review_after="2026-12-09"),
        ])
        rows, _, _ = analyze.reconcile(db, [path])
        transaction_id = rows[0]["id"]

    def check_warning():
        with finance_db.session() as db:
            _, review, _ = analyze.read_report(db)
            charge, = review
            assert charge["id"] == transaction_id
            assert "Charge after cancellation" in charge["review_reason"]

    check_warning()
    with finance_db.transaction(write=True) as connection:
        with pytest.raises(ValueError, match="cancellation"):
            finance_db.save_decision(connection, transaction_id, merchant="Example Video Streaming",
                                     category="Subscriptions", kind="expense", revision=0)
    check_warning()
    with finance_db.transaction(write=True) as connection:
        finance_db.save_decision(connection, transaction_id, merchant="Example Video",
                                 category="Entertainment", kind="expense", revision=0)
    with finance_db.session(write=True) as db:
        analyze.reconcile(db, [path])
    check_warning()
    with finance_db.session() as db:
        assert finance_db.read_transactions(db)[0]["category"] == "Entertainment"


def test_reports_reflect_latest_decision_and_reject_stale_edits(household_db, tmp_path):
    path = tmp_path / "purchase.csv"
    path.write_text("date,account,merchant,amount,status\n"
                    "2027-01-09,card,Unknown,8.00,posted\n", encoding="utf-8")
    with finance_db.transaction(write=True) as connection:
        rows, _, _ = analyze.reconcile(connection.connection.driver_connection, [path])
        transaction_id = rows[0]["id"]
        assert rows[0]["category"] == "Uncategorized"
        for invalid in ("review", "reward", "refund"):
            with pytest.raises(ValueError):
                finance_db.save_decision(connection, transaction_id, merchant="Cafe", category="Dining",
                                         kind=invalid, revision=0)
        finance_db.save_decision(connection, transaction_id, merchant="Cafe", category="Dining",
                                 kind="expense", revision=0)
    with finance_db.transaction(write=True) as connection:
        report, review, _ = analyze.read_report(connection.connection.driver_connection)
        assert report["periods"]["2027-01"]["categories"] == {"Dining": 800}
        assert review == []
        assert finance_db.save_decision(connection, transaction_id, merchant="Cafe", category="Groceries",
                                        kind="expense", revision=1) == 2
    with pytest.raises(ValueError, match="Stale"):
        with finance_db.transaction(write=True) as connection:
            finance_db.save_decision(connection, transaction_id, merchant="Cafe", category="Dining",
                                     kind="expense", revision=1)
    with finance_db.session() as db:
        report, _, _ = analyze.read_report(db)
        assert report["periods"]["2027-01"]["categories"] == {"Groceries": 800}
        assert db.execute("SELECT revision FROM transaction_decisions").fetchone()[0] == 2


@pytest.mark.parametrize("confirmed_count, flagged", [(2, False), (1, True)])
def test_reimport_preserves_rule_notes_and_duplicate_confirmation(household_db, tmp_path,
                                                          confirmed_count, flagged):
    path = tmp_path / "charges.csv"
    charge = "2027-01-09,card,Cafe,8.00,posted\n"
    path.write_text("date,account,merchant,amount,status\n" + charge * 2, encoding="utf-8")
    with finance_db.transaction(write=True) as connection:
        db = connection.connection.driver_connection
        finance_db.write_rules(connection, "merchants", [
            dict(pattern="cafe", category="Dining", review_reason="Check receipt",
                 confirmed_count=confirmed_count),
        ])
        rows, _, _ = analyze.reconcile(db, [path])
        finance_db.save_decision(connection, rows[0]["id"], merchant="Cafe", category="Groceries",
                                 kind="expense", revision=0)
        analyze.reconcile(db, [path])
    with finance_db.session() as db:
        _, review, rows = analyze.read_report(db)
        assert [row["category"] for row in rows] == ["Groceries", "Dining"]
        assert all("Check receipt" in row["review_reason"] for row in review)
        assert [bool(row["duplicate_flag"]) for row in rows] == [flagged, flagged]
