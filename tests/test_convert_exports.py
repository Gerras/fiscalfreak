"""Exercise provider formats through the converter and the canonical CSV reader."""
import csv
from datetime import date
import json

import pytest

from analyze import ingest, load_file
from backend.import_csv import read_csv
from convert_exports import convert
from settings import load_household


def write_export(path, rows):
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)


def bmo_row(ending="2345", *, posted="20270311", amount="-12.34"):
    return {
        "Card #": "000000000000" + ending,
        "Transaction Date": "20270310",
        "Posting Date": posted,
        "Transaction Amount": amount,
        "Description": "Payment Received - Thank You",
    }


def rogers_row(ending):
    return {
        "Card Number": "************" + ending,
        "Date": "2027-03-10",
        "Posted Date": "2027-03-11",
        "Amount": "-12.34",
        "Merchant Name": "Payment Thank You",
        "Activity Type": "TRANS",
        "Activity Status": "APPROVED",
    }


def visa_row(ending, status="Posted"):
    return {
        "Associated card number": "XXXX XXXX XXXX " + ending,
        "Date": "2027-03-10",
        "Description": "Bookstore",
        "Amount": "12.34",
        "Status": status,
        "Type of Transaction": "Debit",
    }


def mapping(identifier, provider, ending):
    return dict(id=identifier, provider=provider, last_four=ending)


def test_visa_import_keeps_separate_cards_and_pending_status(tmp_path):
    source = tmp_path / "cards.csv"
    write_export(source, [visa_row("0012", "Pending"), visa_row("3456")])
    accounts = [mapping("first", "scotia-visa", "0012"), mapping("second", "scotia-visa", "3456")]

    rows, coverage, explicit, balances = read_csv(source, accounts)

    assert [(r["account"], r["status"], r["amount"]) for r in rows] == [
        ("first", "pending", 1234), ("second", "posted", 1234),
    ]
    day = date(2027, 3, 10)
    assert coverage == {"first": [(day, day)], "second": [(day, day)]}
    assert not explicit
    assert balances == {}


def test_migrated_visa_import_matches_the_historical_ledger_identity(tmp_path):
    source = tmp_path / "visa.csv"
    write_export(source, [visa_row("0012")])
    legacy = "scotia-visa:XXXX XXXX XXXX 0012"
    accounts = [mapping("profile-visa", "scotia-visa", "0012"), mapping(legacy, None, None)]

    rows, coverage, _, _ = read_csv(source, accounts)

    assert rows[0]["account"] == legacy
    assert (rows, coverage) == load_file(source)


@pytest.mark.parametrize("provider, row, field", [
    pytest.param("scotia-visa", visa_row("2345"), "Associated card number", id="visa"),
    pytest.param("bmo", bmo_row(), "Card #", id="bmo"),
])
def test_distinct_card_numbers_cannot_share_one_account_across_files(tmp_path, provider, row, field):
    accounts = [mapping("card", provider, "2345")]
    first, second = tmp_path / "first.csv", tmp_path / "second.csv"
    write_export(first, [row])
    write_export(second, [{**row, field: "1" * 12 + "2345"}])
    seen = {}
    read_csv(first, accounts, seen)
    with pytest.raises(ValueError, match="Ambiguous"):
        read_csv(second, accounts, seen)


def test_rogers_cards_with_one_statement_keep_distinct_ids(tmp_path):
    source = tmp_path / "cards.csv"
    write_export(source, [rogers_row("3456"), rogers_row("4567")])
    accounts = [mapping("first", "rogers", "3456"), mapping("second", "rogers", "4567")]

    rows, _, _, _ = read_csv(source, accounts)

    assert [(r["account"], r["kind"], r["amount"]) for r in rows] == [
        ("first", "transfer", -1234), ("second", "transfer", -1234),
    ]


def test_bmo_preamble_and_card_payment_match_cli_conversion(tmp_path, example_profile):
    source = tmp_path / "bmo.csv"
    write_export(source, [bmo_row()])
    source.write_text("Following data is valid as of 2027-03-11\n\n" + source.read_text())
    output = tmp_path / "converted.csv"
    convert(source, output, set())

    rows, coverage, explicit, balances = read_csv(source, [mapping("example-bmo-2345", "bmo", "2345")])

    assert ([dict(row, source=output.name) for row in rows], coverage) == load_file(output)
    assert not explicit
    assert balances == {}


def test_chequing_uses_export_range_and_latest_balance_on_each_day(tmp_path):
    source = tmp_path / "Ultimate_Package_5678_test.csv"
    debit = {
        "Filter": "From date=2027-03-01, To date=2027-03-31",
        "Type of Transaction": "Debit",
        "Amount": "-10.00",
        "Description": "Purchase",
        "Sub-description": "Store",
    }
    write_export(source, [
        dict(debit, Date="2027-03-10", Balance="90.00"),
        dict(debit, Date="2027-03-10", Balance="100.00"),
        dict(debit, Date="2027-03-09", Balance="110.00"),
    ])

    rows, coverage, explicit, balances = read_csv(source, [mapping("bank", "scotia-bank", "5678")])

    assert [row["amount"] for row in rows] == [1000, 1000, 1000]
    assert explicit
    assert coverage == {"bank": [(date(2027, 3, 1), date(2027, 3, 31))]}
    assert balances == {"bank": {"2027-03-10": 9000, "2027-03-09": 11000}}


def test_canonical_requires_known_ids_and_distinguishes_mixed_coverage(tmp_path):
    source = tmp_path / "canonical.csv"
    purchase = dict(date="2027-03-10", account="bank", merchant="Store", amount="12.34",
                    status="posted", coverage_start="2027-03-01", coverage_end="2027-03-31")
    write_export(source, [purchase, dict(purchase, account="cash", coverage_start="", coverage_end="")])
    bank = mapping("bank", "scotia-bank", "5678")
    with pytest.raises(ValueError, match="Unknown account ID"):
        read_csv(source, [bank])

    rows, coverage, explicit, balances = read_csv(source, [bank, mapping("cash", None, None)])

    assert (rows, coverage) == load_file(source)
    assert not explicit
    assert coverage["cash"] == [(date(2027, 3, 10), date(2027, 3, 10))]
    assert balances == {}


@pytest.mark.parametrize("accounts, error", [
    pytest.param([mapping("other", "bmo", "0012")], "Unconfigured", id="wrong-provider"),
    pytest.param([mapping("first", "scotia-visa", "0012"), mapping("second", "scotia-visa", "0012")],
                 "Ambiguous", id="duplicate-ending"),
    pytest.param([mapping("first", "scotia-visa", "0012"), mapping("scotia-visa:****0012", None, None)],
                 "Ambiguous historical", id="different-historical-number"),
])
def test_visa_rejects_unknown_or_ambiguous_accounts(tmp_path, accounts, error):
    source = tmp_path / "cards.csv"
    write_export(source, [visa_row("0012")])
    with pytest.raises(ValueError, match=error):
        read_csv(source, accounts)


@pytest.mark.parametrize("changes, error", [
    pytest.param({"Date": "private"}, "Invalid CSV date", id="bad-date"),
    pytest.param({"Amount": "private"}, "Invalid CSV amount", id="bad-amount"),
    pytest.param({"Amount": "100,000,000,000,000,000.00"}, "exceeds the supported range", id="out-of-range"),
    pytest.param({"Amount": "-1.00"}, "Unexpected Visa debit", id="wrong-sign"),
    pytest.param({"Description": "private\x00"}, "Expected a text CSV", id="binary-content"),
])
def test_invalid_visa_source_rows_are_rejected_without_echoing_values(tmp_path, changes, error):
    source = tmp_path / "cards.csv"
    write_export(source, [visa_row("0012"), dict(visa_row("0012"), **changes)])
    with pytest.raises(ValueError, match=error) as failure:
        read_csv(source, [mapping("visa", "scotia-visa", "0012")])
    assert "private" not in str(failure.value)


@pytest.mark.parametrize("row, account, description", [
    pytest.param(bmo_row(), "example-bmo-2345", "bmo mastercard payment", id="bmo"),
    pytest.param(rogers_row("3456"), "example-rogers-3456", "rogers mastercard payment",
                 id="rogers"),
])
def test_card_payment_is_a_negative_transfer_on_transaction_date(
    tmp_path, example_profile, row, account, description,
):
    source = tmp_path / "card.csv"
    output = tmp_path / "converted.csv"
    write_export(source, [row])
    original = source.read_bytes()

    assert convert(source, output, set()) == 1

    assert source.read_bytes() == original
    rows, _ = load_file(output)
    assert rows == [dict(
        account=account, date="2027-03-10", description=description, amount=-1234,
        status="posted", kind="transfer", source=output.name,
    )]


def test_providers_with_same_last_four_keep_distinct_accounts(tmp_path, example_profile):
    profile = load_household(example_profile)
    profile["accounts"] = [
        dict(id="card-a", provider="bmo", lastFour="2345"),
        dict(id="card-b", provider="rogers", lastFour="2345"),
    ]
    example_profile.write_text(json.dumps(profile), encoding="utf-8")
    outputs = []
    for provider, row in (("bmo", bmo_row()), ("rogers", rogers_row("2345"))):
        source = tmp_path / f"{provider}.csv"
        output = tmp_path / f"converted-{provider}.csv"
        write_export(source, [row])
        convert(source, output, set())
        outputs.append(output)

    rows, _ = ingest(outputs)

    assert [row["account"] for row in rows] == ["card-a", "card-b"]


@pytest.mark.parametrize("row, message", [
    pytest.param(bmo_row(posted="20270309"), "Posting date precedes transaction date",
                 id="early-posting"),
    pytest.param(bmo_row(amount="12.34"), "Expected a negative card payment",
                 id="positive-payment"),
])
def test_invalid_card_export_leaves_no_converted_file(tmp_path, example_profile, row, message):
    source = tmp_path / "card.csv"
    output = tmp_path / "converted.csv"
    write_export(source, [row])

    with pytest.raises(ValueError, match=message):
        convert(source, output, set())

    assert not output.exists()


def test_broken_running_balance_leaves_no_converted_file(tmp_path, example_profile):
    source = tmp_path / "Ultimate_Package_5678_test.csv"
    output = tmp_path / "converted.csv"
    debit = {
        "Filter": "From date=2027-03-01, To date=2027-03-31",
        "Type of Transaction": "Debit",
        "Amount": "-10.00",
        "Description": "Purchase",
        "Sub-description": "Store",
    }
    # The newest debit leaves $90, so the previous closing balance must be $100.
    write_export(source, [
        dict(debit, Date="2027-03-10", Balance="90.00"),
        dict(debit, Date="2027-03-09", Balance="99.00"),
    ])

    with pytest.raises(ValueError, match="Bank running balances do not reconcile"):
        convert(source, output, set())

    assert not output.exists()
