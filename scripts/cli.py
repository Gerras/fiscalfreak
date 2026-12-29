"""Shared standard-library helpers for commands that run before setup or activation."""
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
VENV = ROOT / ".venv"
PYTHON = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def run(*command, cwd=ROOT):
    """Run a setup or maintenance step with the terminal attached for prompts."""
    try:
        subprocess.run(command, cwd=cwd, check=True)
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.returncode) from None
    except OSError as error:
        raise SystemExit(f"Could not run {command[0]}: {error}") from None
    except KeyboardInterrupt:
        raise SystemExit(130) from None


def require_environment():
    if not PYTHON.is_file():
        raise SystemExit("Project Python is missing. Run setup.py first.")


def project_python(*args):
    """Use this checkout's interpreter even if a different environment is active."""
    require_environment()
    run(PYTHON, "-B", *args)
