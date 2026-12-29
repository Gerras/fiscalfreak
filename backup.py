"""Create an encrypted FiscalFreak backup, optionally at a chosen .hfb path."""
import argparse
from pathlib import Path

from scripts.cli import project_python


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, nargs="?", help="New file (defaults to data/backups)")
    destination = parser.parse_args().destination
    if destination:
        project_python("portable_backup.py", destination.expanduser().resolve())
    else:
        project_python("portable_backup.py")


if __name__ == "__main__":
    main()
