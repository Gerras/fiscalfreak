"""Machine paths and household mappings shared by the local CLI and API."""
import json
import os
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
EXAMPLE_PATH = ROOT / "config" / "household.example.json"


def machine_settings():
    if os.environ.get("FINANCE_SCHEMA_ONLY") == "1":
        return {"FINANCE_PROFILE": str(EXAMPLE_PATH)}
    if os.environ.get("FINANCE_TEST_MODE") == "1":
        # Test processes and their CLI children must never fall back to the local .env.
        return {key: os.environ[key] for key in ("DATA_DIR", "FINANCE_PROFILE")}
    values = {}
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            key, separator, value = line.partition("=")
            if not separator or not re.fullmatch(r"[A-Z_][A-Z0-9_]*", key.strip()):
                raise ValueError("Expected NAME=value in .env")
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            values[key.strip()] = value
    return {**values, **os.environ}


def resolve_path(value):
    if not value.strip():
        raise ValueError("Expected a non-empty path")
    return (ROOT / Path(value).expanduser()).resolve()


_machine = machine_settings()
DATA_DIR = resolve_path(_machine.get("DATA_DIR", "data"))
HOST = _machine.get("APP_HOST", "127.0.0.1")
PORT = int(_machine.get("APP_PORT", "8765"))
CURRENCY = _machine.get("CURRENCY", "CAD")
HOUSEHOLD_PATH = resolve_path(_machine.get("FINANCE_PROFILE", "config/household.local.json"))

if HOST != "127.0.0.1" or not 1 <= PORT <= 65535:
    raise ValueError("Use APP_HOST=127.0.0.1 and an APP_PORT between 1 and 65535")
if CURRENCY != "CAD":
    raise ValueError("This app supports CAD only")


def load_household(path=None):
    """Read a local profile, using the example only for an unconfigured installation."""
    source = Path(path) if path is not None else HOUSEHOLD_PATH
    if path is None and "FINANCE_PROFILE" not in _machine and not source.exists():
        source = EXAMPLE_PATH
    profile = json.loads(source.read_text(encoding="utf-8-sig"))
    try:
        monthly = profile["monthly"]
        bills = monthly["bills"]
        if len(bills) != 9 or len({bill["name"] for bill in bills}) != 9:
            raise ValueError("Expected nine uniquely named bills")
        for bill in bills:
            if any(not bill[key].strip() for key in ("name", "sheetLabel")):
                raise ValueError("Missing bill name or sheet label")
            if any(type(bill[key]) is not bool for key in ("midmonth", "include", "carry")):
                raise ValueError("Expected true or false for each bill setting")
            if "excludeFrom" in bill and not valid_month(bill["excludeFrom"]):
                raise ValueError("Invalid exclusion month")
        if not valid_month(monthly["firstMonth"]):
            raise ValueError("Invalid first month")
        if not monthly["cashLabel"].strip() or not monthly["reserveLabel"].strip():
            raise ValueError("Missing cash or reserve label")
        sheet = profile["googleSheets"]
        document, tab = sheet["documentId"], sheet["monthlyTabId"]
        if (document or tab) and not (re.fullmatch(r"[\w-]+", document) and re.fullmatch(r"[0-9]+", tab)):
            raise ValueError("Expected both a spreadsheet ID and numeric tab ID")
        seen = set()
        identifiers = set()
        for account in profile["accounts"]:
            provider, ending, identifier = (account[k] for k in ("provider", "lastFour", "id"))
            if provider not in {"scotia-visa", "scotia-bank", "bmo", "rogers"}:
                raise ValueError("Unknown account provider")
            if not re.fullmatch(r"[0-9]{4}", ending) or not identifier.strip():
                raise ValueError("Invalid account mapping")
            if (provider, ending) in seen or identifier in identifiers:
                raise ValueError("Duplicate account mapping")
            seen.add((provider, ending))
            identifiers.add(identifier)
            if provider != "scotia-bank" and account.get("billIndex") is not None:
                if type(account["billIndex"]) is not int or not 0 <= account["billIndex"] < len(bills):
                    raise ValueError("Invalid card bill index")
    except (KeyError, TypeError, AttributeError) as error:
        raise ValueError("Invalid household profile structure") from error
    return profile


def valid_month(value):
    return bool(re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", value))
