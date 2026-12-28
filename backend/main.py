"""Local-only API and React assets. Reports remain available as offline snapshots."""
import csv
import json
import sqlite3
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

import finance_db
from analyze import cents
from monthly import planner_snapshot
from serve_dashboard import REPORTS
from .local_docs import install_docs
from .schemas import ApiError, Dashboard, MonthlyData, MonthlyPlan, MonthlyUpdate, Revision, SavingsData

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
    if request.method == "PUT":
        if not headers.get("origin") or headers.get("content-type", "").split(";")[0] != "application/json":
            return JSONResponse({"detail": "Expected same-origin JSON request"}, 403)
        size = headers.get("content-length", "")
        if not size.isascii() or not size.isdigit() or len(size) > 7 or not 0 < int(size) <= 1048576:
            return JSONResponse({"detail": "Invalid request size"}, 400)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_input(request: Request, exc: RequestValidationError):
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


@app.get("/api/dashboard", operation_id="getDashboard", responses=READ_ERRORS)
def dashboard() -> Dashboard:
    """Read the selected report range, including estimated cycles and pending policy."""
    report = json.loads((REPORTS / "summary.json").read_text(encoding="utf-8"))
    for item in report["forecast"]["items"]:
        # The original summary stores the recurring register in dollars.
        item["amount"] = cents(item["amount"])
    with (REPORTS / "review.csv").open(encoding="utf-8-sig", newline="") as stream:
        report["review"] = [
            dict(id=row["id"], date=row["date"], description=row["description"],
                 amount=cents(row["amount_cad"]), review_reason=row["review_reason"])
            for row in csv.DictReader(stream)
        ]
    if len(report["review"]) != report["review_count"]:
        raise HTTPException(503, "Report refresh in progress. Try again.")
    return Dashboard.model_validate(report)


@app.get("/api/monthly", operation_id="getMonthly", responses=READ_ERRORS)
def monthly() -> MonthlyData:
    with finance_db.session() as db:
        return MonthlyData(snapshot=planner_snapshot(db), plans=finance_db.read_plans(db))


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
    return save(update.month, update.revision, update.plan)


@app.put("/api/savings", operation_id="saveSavings", responses=WRITE_ERRORS)
@app.put("/savings", include_in_schema=False)
def save_savings(update: SavingsData) -> Revision:
    return save(None, update.revision, update.plan.model_dump())


@app.get("/", include_in_schema=False)
@app.get("/dashboard.html", include_in_schema=False)
def index():
    return FileResponse(DIST / "index.html")


@app.get("/snapshot.html", include_in_schema=False)
def snapshot():
    return FileResponse(REPORTS / "dashboard.html")


@app.get("/ledger.csv", include_in_schema=False)
@app.get("/review.csv", include_in_schema=False)
def download(request: Request):
    filename = request.url.path[1:]
    return FileResponse(REPORTS / filename, media_type="text/csv", filename=filename)
