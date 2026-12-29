"""Install or update FiscalFreak in this checkout."""
import argparse
import os
from pathlib import Path
import shutil
import sys

from scripts.cli import PYTHON, ROOT, VENV, project_python, run


def install():
    """Build the app without replacing local settings or choosing a household."""
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        raise SystemExit("Install Node.js with npm and run setup.py again.")
    if not PYTHON.is_file():
        run(sys.executable, "-m", "venv", VENV)
    project_python("-m", "pip", "install", "--disable-pip-version-check", "-r", "requirements.txt")
    env = ROOT / ".env"
    if not env.exists():
        with env.open("xb") as output:
            output.write((ROOT / ".env.example").read_bytes())
    run(npm, "ci", "--no-audit", "--no-fund", cwd=ROOT / "frontend")
    run(npm, "run", "build", cwd=ROOT / "frontend")
    if (ROOT / ".git").exists():
        run("git", "config", "--local", "core.hooksPath", ".githooks")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--demo", action="store_true", help="Seed an empty household with fictional data")
    modes.add_argument("--restore-from", type=Path, metavar="FILE", help="Restore an encrypted .hfb backup")
    parser.add_argument("--at-sign-in", action="store_true", help="Create a Windows sign-in shortcut")
    args = parser.parse_args()
    if args.at_sign_in and os.name != "nt":
        parser.error("--at-sign-in is available on Windows only")
    if args.restore_from:
        args.restore_from = args.restore_from.expanduser().resolve()
        if not args.restore_from.is_file():
            parser.error("Choose an existing .hfb backup")
    install()
    if args.restore_from:
        project_python("finance_db.py", "restore", args.restore_from)
    elif args.demo:
        project_python("finance_db.py", "seed-demo")
    else:
        project_python("scripts/initialize.py")
    if args.at_sign_in:
        project_python("-m", "scripts.windows_startup")
    print("FiscalFreak setup complete. Run start.py with Python to start the dashboard.")


if __name__ == "__main__":
    main()
