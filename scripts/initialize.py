"""Set up a new household or bring an existing installation up to date."""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from finance_db import DB

if __name__ == "__main__":
    exists = DB.is_file()
    subprocess.run([sys.executable, "-B", "finance_db.py", "upgrade" if exists else "init"],
                   cwd=root, check=True)
    if exists:
        subprocess.run([sys.executable, "-B", "finance_db.py", "reports"], cwd=root, check=True)
