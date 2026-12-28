"""Export a deterministic schema without starting a server or reading household data."""
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ["FINANCE_SCHEMA_ONLY"] = "1"

from backend.main import app


if __name__ == "__main__":
    schema = json.dumps(app.openapi(), indent=2, ensure_ascii=False)
    (ROOT / "openapi.json").write_text(schema + "\n", encoding="utf-8")
