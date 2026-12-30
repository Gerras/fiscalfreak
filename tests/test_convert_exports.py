"""Exercise provider formats through the converter and the canonical CSV reader."""
import csv
import json

import pytest

from analyze import ingest, load_file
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
