"""Reject local household files and common sensitive values in staged content."""
from hashlib import sha256
from pathlib import Path, PurePosixPath
import json
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from settings import DATA_DIR, EXAMPLE_PATH, HOUSEHOLD_PATH
PRIVATE = {"data", "imports", "reports", "backups", ".venv", "node_modules", "dist",
           "test-results", "playwright-report", "__pycache__"}
EXTENSIONS = {".csv", ".pdf", ".db", ".sqlite", ".sqlite3", ".log", ".rev", ".hfb",
              ".zip", ".xlsx", ".xls", ".qfx", ".ofx", ".pem", ".key", ".pfx", ".bak"}
PATTERNS = {
    "spreadsheet link": re.compile(r"docs\.google\.com/spreadsheets/d/[\w-]{20,}", re.I),
    "local user path": re.compile(r"(?:[a-z]:[\\/]+Users|/(?:Users|home))[\\/]+[^\\/\s]+", re.I),
    "private key": re.compile(r"-----BEGIN (?:\w+ )?PRIVATE KEY-----"),
    "possible card number": re.compile(r"(?<!\d)\d{15,19}(?!\d)"),
    "bank export": re.compile(r"(?:Associated card number\s*,|^date,account,merchant,amount,status,kind,coverage_start,coverage_end)", re.M),
    "private configuration": re.compile(r'"(?:documentId|monthlyTabId)"\s*:\s*"?[\w-]{8,}'),
}

def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)

def private_markers():
    profile = HOUSEHOLD_PATH
    if not profile.exists():
        return []
    data = json.loads(profile.read_text(encoding="utf-8-sig"))
    example = json.loads(EXAMPLE_PATH.read_text(encoding="utf-8-sig"))
    sheets = data.get("googleSheets", {})
    markers = [str(s) for s in sheets.values() if s and len(str(s)) >= 6]
    for account in data.get("accounts", []):
        if account in example["accounts"]:
            continue
        markers += [str(account["id"])]
        end = account.get("lastFour")
        if end:
            markers += [str(end)]
    return [re.compile(r"(?<!\d)" + re.escape(marker) + r"(?!\d)") for marker in markers if len(marker) >= 4]

def check(name, body, markers):
    path = PurePosixPath(name.lower())
    resolved = (ROOT / name).resolve()
    if resolved.is_relative_to(DATA_DIR) or resolved == HOUSEHOLD_PATH:
        return "local profile or data directory"
    if (set(path.parts) & PRIVATE or path.suffix in EXTENSIONS or
            (path.name.startswith(".env") and path.name != ".env.example") or
            "config" in path.parts and name != "config/household.example.json" or
            ".local." in path.name or re.search(r"\.(?:db|sqlite3?)-", path.name)):
        return "local file"
    # Only the reviewed mascot may be included as a binary asset.
    if (name == "frontend/public/assets/fiscalfreak.png" and
            sha256(body).hexdigest() == "eab358857b40d2779c59757eef573d7679230b54a5d70b3144720448ceca1de6"):
        return None
    if b"\0" in body:
        return "binary file requiring review"
    try:
        content = body.decode("utf-8-sig")
    except UnicodeDecodeError:
        return "unexpected encoding"
    for reason, pattern in PATTERNS.items():
        if pattern.search(content):
            return reason
    if any(pattern.search(content) or pattern.search(name) for pattern in markers):
        return "local account or sheet identifier"
    return None

def main():
    all_files = "--all" in sys.argv
    names = git("ls-files", "-z") if all_files else git("diff", "--cached", "--name-only", "--diff-filter=ACMRT", "-z")
    markers = private_markers()
    failures = 0
    for raw in names.split(b"\0"):
        if not raw:
            continue
        name = raw.decode("utf-8")
        reason = check(name, git("show", ":" + name), markers)
        if reason:
            print(f"Blocked {name} ({reason})", file=sys.stderr)
            failures += 1
    if failures:
        sys.exit("Review and unstage private files. No matched values were printed.")
    print("Checked staged files for private household data.")

if __name__ == "__main__":
    main()
