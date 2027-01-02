"""API models. All monetary values are integer CAD cents, including dynamic maps."""
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator

from serve_dashboard import validate_plan


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ApiError(Model):
    detail: str


class Statement(Model):
    card: str
    due: str
    amount: int
    billIndex: int | None = Field(None, exclude_if=lambda value: value is None)


class ImportFile(Model):
    name: str
    status: Literal["ready", "duplicate", "error"]
    accounts: list[str]
    rows: int
    start: str | None
    end: str | None
    explicit: bool
    error: str | None
    statement: Statement | None = None


class ImportPreview(Model):
    token: str
    files: list[ImportFile]


class ImportResult(Model):
    imported: int
    skipped: int
    review: int
    statements: int = 0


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
    account: str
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


class PageQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    page: int = Field(1, ge=1, le=10_000_000)
    page_size: int = Field(25, ge=1, le=100)
    sort_direction: Literal["asc", "desc"] = "desc"


class ReviewQuery(PageQuery):
    queue: Literal["attention", "pending"] = "attention"
    sort_by: Literal["date", "account", "description", "amount", "review_reason"] = "date"


class SpendingFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    period: str = Field(pattern=r"^[1-9][0-9]{3}-(0[1-9]|1[0-2])$")
    day: str = Field("", pattern=r"^($|[0-9]{4}-[0-9]{2}-[0-9]{2})$")
    category: str = ""
    merchant: str = ""
    account: str = ""
    search: str = Field("", max_length=500)


class TransactionQuery(SpendingFilters, PageQuery):
    sort_by: Literal["date", "merchant", "category", "account", "amount"] = "date"


class Page(Model):
    page: int
    page_size: int
    total_count: int
    total_pages: int


class ReviewPage(Page):
    attention_count: int
    pending_count: int
    items: list[ReviewItem]


class TransactionPage(Page):
    items: list[SpendingTransaction]
    filtered_net_cents: int


class DayMatch(Model):
    category: bool
    merchant: bool
    both: bool


class SpendingSummary(Model):
    period: str
    transaction_count: int
    daily: dict[str, int]
    largest: SpendingTransaction | None
    accounts: list[str]
    categories: dict[str, int]
    merchants: dict[str, int]
    day_matches: dict[str, DayMatch]


class Dashboard(Model):
    periods: dict[str, Period]
    forecast: Forecast
    coverage: dict[str, list[list[str]]]
    review_count: int
    cycle_day: int | None
    net: int


class DemoDashboard(Dashboard):
    transactions: list[SpendingTransaction]


RepeatedFrequency = Literal["weekly", "biweekly", "twice-monthly"]


class BillSchedule(Model):
    frequency: RepeatedFrequency | Literal["monthly"]
    start: str
    amount: int
    due: str
    day: str
    secondDay: str


class BillDefaults(Model):
    schedule: BillSchedule | None = Field(None, exclude_if=lambda value: value is None)
    historicalOnly: bool = Field(False, exclude_if=lambda value: not value)
    activeFrom: str | None = Field(None, exclude_if=lambda value: value is None)
    index: int
    spending: bool
    card: bool
    midmonth: bool
    include: bool
    carry: bool
    excludeFrom: str | None


class BillMonth(Model):
    amount: int | None
    remaining: int | None
    due: str | None
    awaitingStatement: bool


class MonthlyContribution(Model):
    id: str
    name: str
    due: str
    remaining: int
    spending: bool


class MonthlySnapshot(Model):
    asOf: str
    paidThrough: str | None = None
    names: list[str]
    billDefaults: list[BillDefaults]
    billMonths: dict[str, dict[int, BillMonth]]
    contributions: dict[str, list[MonthlyContribution]]
    spendingCash: bool
    initialMonth: str | None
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
                    "cents, and midmonth-N, include-N and carry-N are booleans for saved bill indices."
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


class HouseholdDraft(Model):
    name: str = Field(max_length=120)
    firstMonth: str = Field(max_length=16)
    cycleDay: str = Field(max_length=8)


class AccountDraft(Model):
    # Earlier import mappings used provider prefixes and masked account numbers.
    id: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_:*\-]{0,63}$")
    name: str = Field(max_length=120)
    kind: Literal["cash", "chequing", "savings", "card", "other"]
    institution: str = Field(max_length=120)
    provider: Literal["", "scotia-bank", "scotia-visa", "bmo", "rogers"] = ""
    lastFour: str = Field(pattern=r"^[0-9]{0,4}$")
    spending: bool
    balance: str = Field(max_length=64)
    balanceDate: str = Field(max_length=16)
    closingDay: str = Field(max_length=8)
    dueDay: str = Field(max_length=8)

    def has_new_id(self):
        return bool(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}", self.id))


class PlanRowDraft(Model):
    id: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")
    name: str = Field(max_length=120)
    amount: str = Field(max_length=64)


class IncomeDraft(PlanRowDraft):
    accountId: str = Field(max_length=64)
    frequency: Literal["", "weekly", "biweekly", "twice-monthly", "monthly", "irregular"]
    payday: str = Field(max_length=16)
    day: str = Field(max_length=8)
    secondDay: str = Field(max_length=8)


class CostDraft(PlanRowDraft):
    frequency: Literal["", "monthly", "quarterly", "annual"]
    estimated: bool
    due: str = Field(max_length=16)
    remaining: str = Field(max_length=64)


class BillDraft(CostDraft):
    frequency: Literal["", "monthly", "quarterly", "annual"] | RepeatedFrequency
    day: str = Field("", max_length=8, exclude_if=lambda value: not value)
    secondDay: str = Field("", max_length=8, exclude_if=lambda value: not value)
    fundingId: str = Field(max_length=64)
    cardIds: list[str] = Field(max_length=100)
    awaitingStatement: bool


class ServiceDraft(CostDraft):
    billId: str = Field(max_length=64)
    paymentId: str = Field(max_length=64)


class PlanSectionDraft(Model):
    answer: Literal["", "none", "listed"] = ""

    @field_validator("rows", check_fields=False)
    @classmethod
    def unique_ids(cls, rows):
        if len({row.id for row in rows}) != len(rows):
            raise ValueError("Duplicate row ID")
        return rows


class IncomeSectionDraft(PlanSectionDraft):
    rows: list[IncomeDraft] = Field(default_factory=list, max_length=100)


class BillsSectionDraft(PlanSectionDraft):
    rows: list[BillDraft] = Field(default_factory=list, max_length=100)


class ServicesSectionDraft(PlanSectionDraft):
    rows: list[ServiceDraft] = Field(default_factory=list, max_length=100)


class ContributionDraft(PlanRowDraft):
    sourceId: str = Field(max_length=64)
    destinationId: str = Field(max_length=64)
    due: str = Field(max_length=16)
    remaining: str = Field(max_length=64)


class SavingsSectionDraft(PlanSectionDraft):
    existing: Literal["", "none", "listed"] = ""
    reserve: str = Field("", max_length=64)
    rows: list[ContributionDraft] = Field(default_factory=list, max_length=100)


class OnboardingDraft(Model):
    """Keep unfinished input as text until the plan is ready for validation."""
    household: HouseholdDraft
    accounts: list[AccountDraft] = Field(max_length=100)

    income: IncomeSectionDraft = Field(default_factory=IncomeSectionDraft)
    bills: BillsSectionDraft = Field(default_factory=BillsSectionDraft)
    services: ServicesSectionDraft = Field(default_factory=ServicesSectionDraft)
    savings: SavingsSectionDraft = Field(default_factory=SavingsSectionDraft)

    @field_validator("accounts")
    @classmethod
    def unique_ids(cls, accounts):
        if len({account.id for account in accounts}) != len(accounts):
            raise ValueError("Duplicate account ID")
        return accounts


class SettingsPlan(Revision):
    """Saved defaults and separately maintained Monthly exceptions."""
    plan: OnboardingDraft
    archivedAccounts: list[str]
    overrides: dict[str, MonthlyPlan]
    readOnlyReason: str | None


class HouseholdEdit(Model):
    section: Literal["household"]
    values: HouseholdDraft


class AccountsEdit(Model):
    section: Literal["accounts"]
    values: list[AccountDraft] = Field(max_length=100)


class IncomeEdit(Model):
    section: Literal["income"]
    values: IncomeSectionDraft


class BillsEdit(Model):
    section: Literal["bills"]
    values: BillsSectionDraft


class ServicesEdit(Model):
    section: Literal["services"]
    values: ServicesSectionDraft


class SavingsEdit(Model):
    section: Literal["savings"]
    values: SavingsSectionDraft


class SettingsUpdate(Revision):
    edit: HouseholdEdit | AccountsEdit | IncomeEdit | BillsEdit | ServicesEdit | SavingsEdit = Field(
        discriminator="section"
    )


class DraftUpdate(Revision):
    page: Literal["household", "accounts", "income", "bills", "services", "savings", "review", "finish"]
    draft: OnboardingDraft

    @field_validator("draft")
    @classmethod
    def validate_new_accounts(cls, draft):
        if any(not account.has_new_id() for account in draft.accounts):
            raise ValueError("Invalid account ID")
        return draft


class OnboardingState(Revision):
    state: Literal["pristine", "draft", "demo", "established"]
    page: Literal["household", "accounts", "income", "bills", "services", "savings", "review", "finish"]
    draft: OnboardingDraft | None


class ReviewIssue(Model):
    page: Literal["household", "accounts", "income", "bills", "services", "savings"]
    message: str


class ReviewDeposit(Model):
    id: str
    destination_id: str
    pay_dates: list[str]
    amount_cents: int
    monthly_cents: int
    estimated: bool


class ReviewCost(Model):
    commitment_id: str
    bill_id: str | None
    service_id: str | None
    frequency: str
    amount_cents: int
    monthly_cents: int
    estimated: bool


class ReviewObligation(Model):
    payment_number: int = Field(1, exclude_if=lambda value: value == 1)
    id: str
    kind: Literal["bill", "statement", "contribution"]
    account_id: str
    due: str | None
    amount_cents: int | None
    remaining_cents: int | None


class ReviewAccount(Model):
    spending: bool
    balance_cents: int | None
    as_of: str | None
    verified: bool
    known_remaining_cents: int
    available_cents: int | None
    shortfall_cents: int | None


class OnboardingReview(Revision):
    month: str
    income: list[ReviewDeposit]
    costs: list[ReviewCost]
    obligations: list[ReviewObligation]
    accounts: dict[str, ReviewAccount]
    income_cents: int
    costs_cents: int
    planned_savings_cents: int
    forecast_cents: int
    balance_cents: int | None
    reserve_cents: int
    known_bills_cents: int
    known_remaining_bills_cents: int
    remaining_savings_cents: int
    available_cents: int | None
    shortfall_cents: int | None
    awaiting_statements: list[str]
    requires_acknowledgement: bool


class FinishRequest(Revision):
    acknowledged: bool


class FinishedPlan(Model):
    name: str
    accounts: int
    bills: int
    services: int
    awaiting_statements: int
