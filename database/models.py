"""SQLite mappings. Legacy primary keys retain their original nullability."""
from sqlalchemy import CheckConstraint, Column, ForeignKey, Index, Integer, Table, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


accounts = Table(
    "accounts", Base.metadata,
    Column("id", Text, primary_key=True, nullable=True),
)

exports = Table(
    "exports", Base.metadata,
    Column("name", Text, primary_key=True, nullable=True),
)

source_rows = Table(
    "source_rows", Base.metadata,
    Column("source", Text, ForeignKey("exports.name", ondelete="CASCADE"), primary_key=True, nullable=True),
    Column("position", Integer, primary_key=True, nullable=True),
    Column("account", Text, ForeignKey("accounts.id")),
    Column("date", Text),
    Column("description", Text),
    Column("amount_cents", Integer),
    Column("status", Text),
    Column("kind", Text),
)

coverage = Table(
    "coverage", Base.metadata,
    Column("source", Text, ForeignKey("exports.name", ondelete="CASCADE"), primary_key=True, nullable=True),
    Column("account", Text, ForeignKey("accounts.id"), primary_key=True, nullable=True),
    Column("start", Text, primary_key=True, nullable=True),
    Column("end", Text, primary_key=True, nullable=True),
)

transactions = Table(
    "transactions", Base.metadata,
    Column("id", Text, primary_key=True, nullable=True),
    Column("account", Text, ForeignKey("accounts.id")),
    Column("date", Text),
    Column("description", Text),
    Column("amount_cents", Integer),
    Column("status", Text),
    Column("kind", Text),
    Column("merchant", Text),
    Column("category", Text),
    Column("occurrences", Integer),
    Column("duplicate_flag", Text),
    Column("classification_note", Text),
    Column("review_reason", Text),
    Column("included", Integer),
    Column("period", Text),
    Index("transaction_dates", "date", "account"),
)

class TransactionDecision(Base):
    """An explicit classification for one ledger occurrence."""

    __tablename__ = "transaction_decisions"
    __table_args__ = (CheckConstraint("revision > 0"),)

    transaction_id: Mapped[str] = mapped_column(ForeignKey("transactions.id"), primary_key=True)
    merchant: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    revision: Mapped[int]


transaction_sources = Table(
    "transaction_sources", Base.metadata,
    Column("transaction_id", Text, ForeignKey("transactions.id", ondelete="CASCADE"),
           primary_key=True, nullable=True),
    Column("source", Text, ForeignKey("exports.name"), primary_key=True, nullable=True),
)

rule_revisions = Table(
    "rule_revisions", Base.metadata,
    Column("name", Text, primary_key=True, nullable=True),
    Column("revision", Integer, nullable=False),
)

merchant_rules = Table(
    "merchant_rules", Base.metadata,
    Column("position", Integer, primary_key=True, nullable=True),
    Column("fields", Text),
    Column("pattern", Text),
    Column("account", Text),
    Column("date", Text),
    Column("start", Text),
    Column("end", Text),
    Column("amount_cents", Integer),
    Column("amount_is_integer", Integer),
    Column("kind", Text),
    Column("category", Text),
    Column("merchant", Text),
    Column("review_reason", Text),
    Column("confirmed_count", Integer),
)

recurring = Table(
    "recurring", Base.metadata,
    Column("position", Integer, primary_key=True, nullable=True),
    Column("fields", Text),
    Column("name", Text),
    Column("amount_cents", Integer),
    Column("amount_is_integer", Integer),
    Column("frequency", Text),
    Column("billing_day", Integer),
    Column("category", Text),
    Column("status", Text),
    Column("note", Text),
    Column("renewal_month", Text),
    Column("review_after", Text),
    Column("final_payment", Text),
)

monthly_snapshot = Table(
    "monthly_snapshot", Base.metadata,
    Column("id", Integer, primary_key=True, nullable=True),
    Column("as_of", Text),
    Column("cash_cents", Integer),
    Column("reserve_cents", Integer),
    CheckConstraint("id=1"),
)

monthly_remaining = Table(
    "monthly_remaining", Base.metadata,
    Column("bill", Integer, primary_key=True, nullable=True),
    Column("amount_cents", Integer),
)

monthly_history = Table(
    "monthly_history", Base.metadata,
    Column("month", Text, primary_key=True, nullable=True),
    Column("bill", Integer, primary_key=True, nullable=True),
    Column("amount_cents", Integer),
)

monthly_payments = Table(
    "monthly_payments", Base.metadata,
    Column("id", Integer, primary_key=True, nullable=True),
    Column("paid_through", Text),
    Column("note", Text),
    CheckConstraint("id=1"),
)


class MonthlyPlan(Base):
    __tablename__ = "monthly_plans"

    month: Mapped[str] = mapped_column(Text, primary_key=True, nullable=True)
    revision: Mapped[int]


monthly_overrides = Table(
    "monthly_overrides", Base.metadata,
    Column("month", Text, ForeignKey("monthly_plans.month", ondelete="CASCADE"),
           primary_key=True, nullable=True),
    Column("field", Text, primary_key=True, nullable=True),
    Column("value", Integer),
)


class Savings(Base):
    __tablename__ = "savings"
    __table_args__ = (CheckConstraint("id=1"),)

    id: Mapped[int] = mapped_column(primary_key=True, nullable=True)
    revision: Mapped[int]


savings_entries = Table(
    "savings_entries", Base.metadata,
    Column("group_name", Text, primary_key=True, nullable=True),
    Column("position", Integer, primary_key=True, nullable=True),
    Column("name", Text),
    Column("amount_cents", Integer),
)

balances = Table(
    "balances", Base.metadata,
    Column("date", Text, primary_key=True, nullable=True),
    Column("amount_cents", Integer),
)

statements = Table(
    "statements", Base.metadata,
    Column("source", Text, primary_key=True, nullable=True),
    Column("card", Text),
    Column("due", Text),
    Column("amount_cents", Integer),
    Column("bill_id", Text, ForeignKey("bills.id")),
)

report_options = Table(
    "report_options", Base.metadata,
    Column("id", Integer, primary_key=True, nullable=True),
    Column("start", Text),
    Column("end", Text),
    Column("cycle_day", Integer),
    Column("include_pending", Integer, nullable=False),
    Column("as_of", Text),
    CheckConstraint("id=1"),
    CheckConstraint("cycle_day BETWEEN 1 AND 28"),
    CheckConstraint("include_pending IN (0,1)"),
)


class Household(Base):
    __tablename__ = "household"
    __table_args__ = (CheckConstraint("id=1"), CheckConstraint("state IN ('demo', 'established', 'draft')"))

    id: Mapped[int] = mapped_column(primary_key=True)
    state: Mapped[str] = mapped_column(Text)
    first_month: Mapped[str | None] = mapped_column(Text)
    reserve_cents: Mapped[int | None]
    name: Mapped[str | None] = mapped_column(Text)
    plan_revision: Mapped[int] = mapped_column(server_default="0")


class Draft(Base):
    __tablename__ = "onboarding_draft"
    __table_args__ = (CheckConstraint("revision > 0"),)

    id: Mapped[int] = mapped_column(ForeignKey("household.id"), primary_key=True)
    revision: Mapped[int]
    page: Mapped[str] = mapped_column(Text)
    payload: Mapped[str] = mapped_column(Text)


class PlanAccount(Base):
    __tablename__ = "plan_accounts"
    __table_args__ = (CheckConstraint("spending IN (0,1)"),)

    id: Mapped[str] = mapped_column(ForeignKey("accounts.id"), primary_key=True)
    name: Mapped[str | None] = mapped_column(Text)
    provider: Mapped[str | None] = mapped_column(Text)
    last_four: Mapped[str | None] = mapped_column(Text)
    position: Mapped[int | None] = mapped_column(unique=True)
    spending: Mapped[int | None]
    archived: Mapped[int] = mapped_column(server_default="0")
    closing_day: Mapped[int | None]
    due_day: Mapped[int | None]
    kind: Mapped[str | None] = mapped_column(Text)
    institution: Mapped[str | None] = mapped_column(Text)


class AccountBalance(Base):
    __tablename__ = "account_balances"

    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id"), primary_key=True)
    as_of: Mapped[str] = mapped_column(Text, primary_key=True)
    source: Mapped[str] = mapped_column(Text, primary_key=True)
    amount_cents: Mapped[int]


class Commitment(Base):
    __tablename__ = "commitments"
    __table_args__ = (CheckConstraint("estimated IN (0,1)"),)

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    amount_cents: Mapped[int | None]
    frequency: Mapped[str | None] = mapped_column(Text)
    due_day: Mapped[int | None]
    effective_from: Mapped[str | None] = mapped_column(Text)
    estimated: Mapped[int | None]
    first_due: Mapped[str | None] = mapped_column(Text)
    second_day: Mapped[int | None]


class Bill(Base):
    __tablename__ = "bills"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    position: Mapped[int] = mapped_column(unique=True)
    legacy_index: Mapped[int | None] = mapped_column(unique=True)
    name: Mapped[str | None] = mapped_column(Text)
    commitment_id: Mapped[str | None] = mapped_column(ForeignKey("commitments.id"), unique=True)
    funding_id: Mapped[str | None] = mapped_column(ForeignKey("accounts.id"))
    midmonth: Mapped[int | None]
    included: Mapped[int | None]
    carry: Mapped[int | None]
    exclude_from: Mapped[str | None] = mapped_column(Text)


class StatementCard(Base):
    __tablename__ = "statement_cards"

    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id"), primary_key=True)
    bill_id: Mapped[str] = mapped_column(ForeignKey("bills.id"))


class Service(Base):
    __tablename__ = "services"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    commitment_id: Mapped[str] = mapped_column(ForeignKey("commitments.id"), unique=True)
    name: Mapped[str] = mapped_column(Text)
    payment_id: Mapped[str | None] = mapped_column(ForeignKey("accounts.id"))
    legacy_position: Mapped[int | None] = mapped_column(unique=True)
    archived: Mapped[int] = mapped_column(server_default="0")


class Income(Base):
    __tablename__ = "income"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    destination_id: Mapped[str] = mapped_column(ForeignKey("accounts.id"))
    amount_cents: Mapped[int | None]
    frequency: Mapped[str] = mapped_column(Text)
    payday: Mapped[str | None] = mapped_column(Text)
    day: Mapped[int | None]
    second_day: Mapped[int | None]


class Contribution(Base):
    __tablename__ = "contributions"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    source_id: Mapped[str] = mapped_column(ForeignKey("accounts.id"))
    destination_id: Mapped[str | None] = mapped_column(ForeignKey("accounts.id"))
    due: Mapped[str] = mapped_column(Text)
    amount_cents: Mapped[int]
    remaining_cents: Mapped[int]


class BillMonth(Base):
    __tablename__ = "bill_months"
    __table_args__ = (CheckConstraint("awaiting_statement IN (0,1)"),)

    month: Mapped[str] = mapped_column(Text, primary_key=True)
    bill_id: Mapped[str] = mapped_column(ForeignKey("bills.id"), primary_key=True)
    amount_cents: Mapped[int | None]
    remaining_cents: Mapped[int | None]
    due: Mapped[str | None] = mapped_column(Text)
    awaiting_statement: Mapped[int | None]
