"""Restore a FiscalFreak backup into an empty household with the dashboard stopped."""
import argparse
from pathlib import Path

from scripts.cli import project_python


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path, nargs="?", help="Existing encrypted .hfb backup")
    backup = parser.parse_args().backup
    if backup is None:
        try:
            backup = Path(input("Path to encrypted .hfb backup: ").strip().strip('"'))
        except EOFError:
            parser.error("Provide the path to your .hfb backup")
    backup = backup.expanduser()
    if not backup.is_file():
        parser.error("Choose an existing .hfb backup")
    project_python("finance_db.py", "restore", backup.resolve())


if __name__ == "__main__":
    main()
