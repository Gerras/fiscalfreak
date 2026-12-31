"""Local-only SQLite API and React assets."""
import sqlite3
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

import finance_db
from analyze import cents, csv_text, read_report, read_spending
from monthly import planner_snapshot
from .demo import demo_report
from .finish import finish_plan, review_plan
from .imports import MAX_FILES, MAX_REQUEST_BYTES as MAX_IMPORT_BYTES, commit_imports, preview_imports
from .local_docs import install_docs
from .onboarding import read_onboarding, save_draft
from .restore import MAX_REQUEST_BYTES, RESTORE_PATH, household_access, restore_backup
from .settings_plan import read_settings, save_settings
from .table_queries import review_page, spending_summary, transaction_page
from .schemas import (
    ApiError, Dashboard, DemoDashboard, DraftUpdate, MonthlyData, MonthlyPlan, MonthlyUpdate, OnboardingState,
    FinishedPlan, FinishRequest, ImportPreview, ImportResult, OnboardingReview, ReviewIssue, Revision, SavingsData,
    ReviewPage, ReviewQuery, SpendingFilters, SpendingReport, SpendingSummary, SpendingTransaction,
    SettingsPlan, SettingsUpdate, TransactionPage, TransactionQuery,
)

DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"
app = FastAPI(
    title="FiscalFreak",
    version="1.0.0",
    description="Local CAD reports and editable household plans. All amounts are integer cents.",
    docs_url=None,
    redoc_url=None,
)
install_docs(app)
app.mount("/assets", StaticFiles(directory=DIST / "assets", check_dir=False), name="assets")


@app.middleware("http")
async def local_requests(request: Request, call_next):
    """Keep the localhost and same-origin checks used by the original service."""
    headers = request.headers
    host = headers.get("host")
    origin = f"http://{host}"
    server = request.scope.get("server")
    if not server or host != f"127.0.0.1:{server[1]}":
        return JSONResponse({"detail": "Invalid host"}, 400)
    if headers.get("sec-fetch-site") == "cross-site" or headers.get("origin", origin) != origin:
        return JSONResponse({"detail": "Cross-origin request denied"}, 403)
    restoring = request.method == "PUT" and request.url.path == RESTORE_PATH
    importing = request.method == "POST" and request.url.path.rstrip("/") in (
        "/api/imports/preview", "/api/imports/commit",
    )
    if request.method == "PUT" or importing:
        expected = "multipart/form-data" if restoring or importing else "application/json"
        if not headers.get("origin") or headers.get("content-type", "").split(";")[0] != expected:
            return JSONResponse({"detail": "Expected same-origin request"} if restoring or importing else
                                {"detail": "Expected same-origin JSON request"}, 403)
        size = headers.get("content-length", "")
        limit = MAX_IMPORT_BYTES if importing else MAX_REQUEST_BYTES if restoring else 1048576
        if (not size.isascii() or not size.isdigit() or len(size) > len(str(limit))
                or not 0 < int(size) <= limit or "transfer-encoding" in headers):
            return JSONResponse({"detail": "Invalid request size"}, 400)
    path = request.url.path
    if path.startswith("/api/") or path in ("/monthly", "/savings", "/ledger.csv", "/review.csv"):
        with household_access(restoring) as allowed:
            if not allowed:
                return JSONResponse({"detail": "Household busy. Wait for other requests to finish."}, 409)
            response = await call_next(request)
    else:
        response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_input(request: Request, exc: RequestValidationError):
    if request.method == "GET":
        return await request_validation_exception_handler(request, exc)
    if request.method == "POST":
        return JSONResponse({"detail": f"Select up to {MAX_FILES} CSV files and preview them before importing."}, 400)
    return JSONResponse({"detail": "Invalid plan"}, 400)


@app.exception_handler(sqlite3.Error)
@app.exception_handler(OSError)
@app.exception_handler(ValueError)
async def unavailable(request: Request, exc: Exception):
    return JSONResponse({"detail": "Household data unavailable. Check the local files and try again."}, 503)


READ_ERRORS = {503: {"model": ApiError, "description": "Local data unavailable"}}
WRITE_ERRORS = {
    **READ_ERRORS,
    400: {"model": ApiError, "description": "Invalid plan"},
    403: {"model": ApiError, "description": "Expected a same-origin JSON request"},
    409: {"model": ApiError, "description": "Another tab saved a newer revision"},
    "default": {"model": ApiError, "description": "Request failed"},
}


@app.get("/api/onboarding", operation_id="getOnboarding", responses=READ_ERRORS)
def onboarding() -> OnboardingState:
    with finance_db.transaction() as connection:
        return read_onboarding(connection)


@app.put("/api/onboarding/draft", operation_id="saveOnboardingDraft", responses=WRITE_ERRORS)
def save_onboarding(update: DraftUpdate) -> OnboardingState:
    with finance_db.transaction(write=True) as connection:
        return save_draft(connection, update)


@app.put(RESTORE_PATH, operation_id="restoreOnboardingBackup", status_code=204, responses={
    **READ_ERRORS,
    400: {"model": ApiError, "description": "Invalid backup or passphrase"},
    403: {"model": ApiError, "description": "Expected same-origin multipart request"},
    409: {"model": ApiError, "description": "Household is busy or already in use"},
})
def restore_onboarding_backup(backup: UploadFile = File(), passphrase: str = Form(min_length=1)):
    """Restore a portable backup only into an untouched installation."""
    restore_backup(backup, passphrase)


@app.get("/api/onboarding/review", operation_id="getOnboardingReview", responses=WRITE_ERRORS)
def onboarding_review(revision: int = Query(ge=1)) -> OnboardingReview | ReviewIssue:
    with finance_db.transaction() as connection:
        return review_plan(connection, revision)


@app.put("/api/onboarding/finish", operation_id="finishOnboarding", responses=WRITE_ERRORS)
def finish_onboarding(update: FinishRequest) -> FinishedPlan:
    with finance_db.transaction(write=True) as connection:
        return finish_plan(connection, update)


@app.get("/api/settings/plan", operation_id="getSettingsPlan", responses=WRITE_ERRORS)
def settings_plan() -> SettingsPlan:
    with finance_db.transaction() as connection:
        return read_settings(connection)


@app.put("/api/settings/plan", operation_id="saveSettingsPlan", responses=WRITE_ERRORS)
def update_settings_plan(update: SettingsUpdate) -> SettingsPlan:
    with finance_db.transaction(write=True) as connection:
        return save_settings(connection, update)


IMPORT_ERRORS = {
    **READ_ERRORS,
    400: {"model": ApiError, "description": "Invalid selection"},
    403: {"model": ApiError, "description": "Expected a same-origin multipart request"},
    409: {"model": ApiError, "description": "Preview is stale"},
    "default": {"model": ApiError, "description": "Request failed"},
}


@app.post("/api/imports/preview", operation_id="previewImports", responses=IMPORT_ERRORS)
def preview_upload(files: list[UploadFile] = File(min_length=1, max_length=MAX_FILES)) -> ImportPreview:
    return preview_imports(files)


@app.post("/api/imports/commit", operation_id="commitImports", responses=IMPORT_ERRORS)
def commit_upload(
    files: list[UploadFile] = File(min_length=1, max_length=MAX_FILES),
    token: str = Form(min_length=1, max_length=64),
) -> ImportResult:
    return commit_imports(files, token)


@app.get("/api/dashboard", operation_id="getDashboard", responses=READ_ERRORS)
def dashboard() -> Dashboard:
    """Read the selected report range, including estimated cycles and pending policy."""
    with finance_db.session() as db:
        report, _, _ = read_report(db)
    return Dashboard.model_validate(api_amounts(report))


def api_amounts(report):
    """Convert recurring rule amounts from dollars to cents for dashboard responses."""
    for item in report["forecast"]["items"]:
        item["amount"] = cents(item["amount"])
    return report


@app.get("/api/demo/dashboard", operation_id="getDemoDashboard", responses=READ_ERRORS)
def demo_dashboard() -> DemoDashboard:
    """Preview fictional reports without opening a household database."""
    return DemoDashboard.model_validate(api_amounts(demo_report()))


@app.get("/api/spending", operation_id="getSpending", responses=READ_ERRORS)
def spending(period: str = Query(pattern=r"^[1-9][0-9]{3}-(0[1-9]|1[0-2])$")) -> SpendingReport:
    """Purchases and merchant refunds counted in the Overview period, in CAD cents."""
    with finance_db.session() as db:
        rows = read_spending(db, period)
    return SpendingReport(period=period, transactions=[
        SpendingTransaction(**{key: row[key] for key in SpendingTransaction.model_fields})
        for row in rows
    ])


@app.get("/api/spending/transactions", operation_id="getTransactions", responses=READ_ERRORS)
def transactions(query: TransactionQuery = Query()) -> TransactionPage:
    """Page through matching purchases and refunds. The net covers all matching rows."""
    with finance_db.session() as db:
        return transaction_page(db, query)


@app.get("/api/spending/summary", operation_id="getSpendingSummary", responses=READ_ERRORS)
def spending_totals(query: SpendingFilters = Query()) -> SpendingSummary:
    """Whole-period totals and linked filter choices, independent of table pagination."""
    with finance_db.session() as db:
        return spending_summary(db, query)


@app.get("/api/review", operation_id="getReview", responses=READ_ERRORS)
def review(query: ReviewQuery = Query()) -> ReviewPage:
    """Page through the same flags as the full review download."""
    with finance_db.session() as db:
        return review_page(db, query)


@app.get("/api/monthly", operation_id="getMonthly", responses=READ_ERRORS)
def monthly() -> MonthlyData:
    with finance_db.transaction() as connection:
        db = connection.connection.driver_connection
        return MonthlyData(snapshot=planner_snapshot(connection), plans=finance_db.read_plans(db))


@app.get("/monthly", include_in_schema=False)
def legacy_monthly() -> dict[str, MonthlyPlan]:
    with finance_db.session() as db:
        return finance_db.read_plans(db)


@app.get("/api/savings", operation_id="getSavings", responses=READ_ERRORS)
@app.get("/savings", include_in_schema=False)
def savings() -> SavingsData:
    with finance_db.session() as db:
        data = finance_db.read_savings(db)
    if data is None:
        raise HTTPException(503, "Savings plan unavailable")
    return SavingsData.model_validate(data)


def save(month: str | None, revision: int, plan: dict) -> Revision:
    if not finance_db.update_plan(month, revision, plan):
        raise HTTPException(409, "This plan was updated in another tab")
    return Revision(revision=revision + 1)


@app.put("/api/monthly", operation_id="saveMonthly", responses=WRITE_ERRORS)
@app.put("/monthly", include_in_schema=False)
def save_monthly(update: MonthlyUpdate) -> Revision:
    try:
        return save(update.month, update.revision, update.plan)
    except ValueError as error:
        raise HTTPException(400, "Invalid monthly plan") from error


@app.put("/api/savings", operation_id="saveSavings", responses=WRITE_ERRORS)
@app.put("/savings", include_in_schema=False)
def save_savings(update: SavingsData) -> Revision:
    return save(None, update.revision, update.plan.model_dump())


@app.get("/", include_in_schema=False)
@app.get("/dashboard.html", include_in_schema=False)
def index():
    return FileResponse(DIST / "index.html")


@app.get("/ledger.csv", include_in_schema=False)
@app.get("/review.csv", include_in_schema=False)
def download(request: Request):
    filename = request.url.path[1:]
    with finance_db.session() as db:
        _, review, ledger = read_report(db, with_sources=True)
    rows = review if filename == "review.csv" else ledger
    return Response(csv_text(rows), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})
