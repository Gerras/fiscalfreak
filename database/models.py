"""The v2 schema. SQLite permits NULL in ordinary primary keys unless declared NOT NULL."""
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
