"""Start the local dashboard from the CLI or a sign-in shortcut."""
import os
from pathlib import Path
import re
import sys

from settings import HOST, PORT, ROOT

ADDRESS = (HOST, PORT)


def validate_plan(plan, *, bill_indices=None):
    if not isinstance(plan, dict):
        raise ValueError("Invalid plan")
    for key, value in plan.items():
        field, _, index = key.partition("-")
        if index and (not re.fullmatch(r"0|[1-9][0-9]{0,18}", index)
                      or (bill_indices is not None and int(index) not in bill_indices)):
            raise ValueError("Unknown bill")
        if index and field in ("midmonth", "include", "carry"):
            if type(value) is not bool:
                raise ValueError("Invalid bill setting")
        elif key in ("cash", "reserve") or (index and field in ("amount", "remaining")):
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
            os.execv(executable, [str(executable), "-B", str(ROOT / "serve_dashboard.py"), *sys.argv[1:]])

    import uvicorn
    from backend.main import app

    # pythonw has no stdout/stderr. Uvicorn's console formatter expects a tty.
    options = {"log_config": None} if sys.stderr is None else {}
    options.update(host=ADDRESS[0], port=ADDRESS[1], access_log=False)
    if "--background" not in sys.argv[1:]:
        uvicorn.run(app, **options)
        return

    class BackgroundServer(uvicorn.Server):
        """Signal the launcher only after a successful bind."""

        async def startup(self, sockets=None):
            await super().startup(sockets=sockets)
            if self.started:
                print(os.getpid(), flush=True)

    BackgroundServer(uvicorn.Config(app, **options)).run()


if __name__ == "__main__":
    main()
