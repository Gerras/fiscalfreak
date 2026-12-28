"""Start the local dashboard, including from the existing Windows sign-in shortcut."""
import os
from pathlib import Path
import re
import sys

import finance_db
from settings import DATA_DIR, HOST, PORT, ROOT

ADDRESS = (HOST, PORT)
REPORTS = DATA_DIR / "reports"


def read_plans():
    with finance_db.session() as db:
        return finance_db.read_plans(db)


def validate_plan(plan):
    if not isinstance(plan, dict):
        raise ValueError("Invalid plan")
    for key, value in plan.items():
        if re.fullmatch(r"(midmonth|include|carry)-[0-8]", key):
            if type(value) is not bool:
                raise ValueError("Invalid bill setting")
        elif re.fullmatch(r"cash|reserve|(amount|remaining)-[0-8]", key):
            if type(value) is not int or abs(value) > 10**12 or (key != "cash" and value < 0):
                raise ValueError("Invalid amount")
        else:
            raise ValueError("Unknown field")


def validate_savings(plan):
    if not isinstance(plan, dict) or set(plan) != {"accounts", "allocations"}:
        raise ValueError("Invalid savings plan")
    for group, rows in plan.items():
        if not isinstance(rows, list):
            raise ValueError("Expected a list")
        for row in rows:
            if not isinstance(row, dict) or set(row) != {"name", "amount"}:
                raise ValueError("Invalid savings entry")
            name, amount = row["name"], row["amount"]
            if not isinstance(name, str) or not name.strip() or len(name) > 120:
                raise ValueError("Invalid name")
            if type(amount) is not int or abs(amount) > 10**12 or (group == "allocations" and amount < 0):
                raise ValueError("Invalid amount")


def main():
    # Run the bundled app environment even when started with global pythonw.exe.
    venv = ROOT / ".venv"
    if Path(sys.prefix).resolve() != venv.resolve():
        if os.name == "nt":
            executable = venv / "Scripts" / ("pythonw.exe" if sys.stdout is None else "python.exe")
        else:
            executable = venv / "bin" / "python"
        if executable.is_file():
            os.execv(executable, [str(executable), "-B", str(ROOT / "serve_dashboard.py")])

    import uvicorn
    from backend.main import app

    # pythonw has no stdout/stderr. Uvicorn's console formatter expects a tty.
    options = {"log_config": None} if sys.stderr is None else {}
    uvicorn.run(app, host=ADDRESS[0], port=ADDRESS[1], access_log=False, **options)


if __name__ == "__main__":
    main()
