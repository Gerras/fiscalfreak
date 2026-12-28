"""API models. All monetary values are integer CAD cents, including dynamic maps."""
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator

from serve_dashboard import validate_plan


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ApiError(Model):
    detail: str


class Period(Model):
    start: str
    end: str
    complete: bool
    categories: dict[str, int]
    groceries: dict[str, int]
    merchants: dict[str, int]
    excluded: dict[str, int]
    total: int
    charges: int
    refunds: int
    pending: int


class RecurringItem(Model):
    name: str
    category: str
    frequency: str
    status: str
    amount: int
    forecast_active: bool
    actual_by_period: dict[str, int]
    billing_day: int | None = None
    renewal_month: str | None = None
    final_payment: str | None = None
    review_after: str | None = None
    note: str | None = None


class Forecast(Model):
    as_of: str
    monthly: int
    quarterly: int
    annual: int
    annual_monthly_equivalent: int
    quarterly_monthly_equivalent: int
    ending_monthly: int
    monthly_after_ending: int
    monthly_equivalent: int
    items: list[RecurringItem]


class ReviewItem(Model):
    id: str
    date: str
    description: str
    amount: int
    review_reason: str


class SpendingTransaction(Model):
    id: str
    date: str
    merchant: str
    description: str
    category: str
    account: str
    amount: int
    kind: str
    status: str


class SpendingReport(Model):
    period: str
    transactions: list[SpendingTransaction]


class Dashboard(Model):
    periods: dict[str, Period]
    forecast: Forecast
    coverage: dict[str, list[list[str]]]
    review_count: int
    cycle_day: int | None
    net: int
    review: list[ReviewItem]


class Statement(Model):
    card: str
    due: str
    amount: int


class BillDefaults(Model):
    card: bool
    midmonth: bool
    include: bool
    carry: bool
    excludeFrom: str | None


class MonthlySnapshot(Model):
    asOf: str
    paidThrough: str | None = None
    names: list[str]
    billDefaults: list[BillDefaults]
    sheetUrl: str | None
    firstMonth: str
    cash: int | None
    reserve: int | None
    remaining: list[int | None]
    history: dict[str, list[int | None]]
    balances: dict[str, int]
    statements: list[Statement]
    skipped: int


class Revision(Model):
    revision: int = Field(ge=0)


class MonthlyPlan(Revision):
    plan: dict[str, StrictInt | StrictBool] = Field(
        description="Only local overrides. cash and reserve are cents. amount-N and remaining-N are "
                    "cents, and midmonth-N, include-N and carry-N are booleans for bill indices 0–8."
    )

    @field_validator("plan")
    @classmethod
    def validate_fields(cls, value):
        validate_plan(value)
        return value


class MonthlyUpdate(MonthlyPlan):
    month: str = Field(pattern=r"^20\d\d-(0[1-9]|1[0-2])$")


class MonthlyData(Model):
    snapshot: MonthlySnapshot | None
    plans: dict[str, MonthlyPlan]


class SavingsAccount(Model):
    name: str = Field(min_length=1, max_length=120, pattern=r"\S")
    amount: int = Field(ge=-10**12, le=10**12)


class Allocation(SavingsAccount):
    amount: int = Field(ge=0, le=10**12)


class SavingsPlan(Model):
    accounts: list[SavingsAccount]
    allocations: list[Allocation]


class SavingsData(Revision):
    plan: SavingsPlan
