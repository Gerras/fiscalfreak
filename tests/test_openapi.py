"""Verify the live API contract, schema export and local documentation independently."""
import json
from pathlib import Path
import subprocess
import sys

import pytest

pytestmark = [pytest.mark.api, pytest.mark.anyio]


async def test_openapi_exposes_stable_operations_and_conflict_responses(open_client):
    async with open_client() as client:
        response = await client.get("/openapi.json")
    assert response.status_code == 200
    schema = response.json()
    assert schema["info"]["title"] == "FiscalFreak"
    paths = schema["paths"]
    for path, operation_id in [
        ("/api/onboarding", "getOnboarding"),
        ("/api/onboarding/review", "getOnboardingReview"),
        ("/api/settings/plan", "getSettingsPlan"),
        ("/api/dashboard", "getDashboard"),
        ("/api/demo/dashboard", "getDemoDashboard"),
        ("/api/spending", "getSpending"),
        ("/api/spending/transactions", "getTransactions"),
        ("/api/spending/summary", "getSpendingSummary"),
        ("/api/review", "getReview"),
        ("/api/monthly", "getMonthly"),
        ("/api/savings", "getSavings"),
    ]:
        assert paths[path]["get"]["operationId"] == operation_id
    for path, operation_id in [
        ("/api/onboarding/draft", "saveOnboardingDraft"),
        ("/api/onboarding/finish", "finishOnboarding"),
        ("/api/onboarding/restore", "restoreOnboardingBackup"),
        ("/api/settings/plan", "saveSettingsPlan"),
        ("/api/savings", "saveSavings"),
        ("/api/monthly", "saveMonthly"),
    ]:
        operation = paths[path]["put"]
        assert operation["operationId"] == operation_id
        assert {"400", "403", "409", "503"} <= operation["responses"].keys()
    restore = paths["/api/onboarding/restore"]["put"]
    assert "multipart/form-data" in restore["requestBody"]["content"]
    assert "204" in restore["responses"]


@pytest.mark.slow
async def test_exported_schema_matches_live_api(open_client, tmp_path):
    exporter = Path(__file__).resolve().parents[1] / "backend" / "export_schema.py"
    output = tmp_path / "openapi.json"
    result = subprocess.run(
        [sys.executable, "-B", str(exporter), "--output", str(output)],
        capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stderr
    async with open_client() as client:
        response = await client.get("/openapi.json")
    assert response.status_code == 200
    assert json.loads(output.read_text(encoding="utf-8")) == response.json()


async def test_docs_use_local_assets(open_client):
    async with open_client() as client:
        docs = await client.get("/docs")
    assert docs.status_code == 200
    assert "FiscalFreak API" in docs.text
    assert "/assets/fiscalfreak.png" in docs.text
    assert "/docs-assets/swagger-ui-bundle.js" in docs.text
    assert "https://" not in docs.text
