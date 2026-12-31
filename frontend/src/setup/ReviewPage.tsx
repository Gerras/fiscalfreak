import type { FinishedPlan, OnboardingReview, ReviewIssue } from "../api/generated";
import { Button } from "../components/ui";
import { repeats } from "../forms/schedule";
import { money, monthLabel } from "../utils";
import type { PlanDraft } from "./planDraft";

const sections = {
  household: "household",
  accounts: "accounts",
  income: "income",
  bills: "bills",
  services: "recurring expenses",
  savings: "savings",
} satisfies Record<ReviewIssue["page"], string>;

/** Present the exact cents from the server, including a distinct unknown state. */
function Amount({
  label,
  value,
  total = false,
}: {
  label: string;
  value: number | null;
  total?: boolean;
}) {
  return (
    <div
      className={`flex flex-wrap justify-between gap-x-2 ${
        total ? "mt-2 border-t border-line pt-2 font-bold" : "text-sm"
      }`}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value === null ? "Incomplete" : money(value)}</dd>
    </div>
  );
}

/** Explain the forecast and cash schedule with the names from the reviewed revision. */
function Schedule({ draft, plan }: { draft: PlanDraft; plan: OnboardingReview }) {
  const income = new Map(draft.income.rows.map((row) => [row.id, row.name]));
  const bills = new Map(draft.bills.rows.map((row) => [row.id, row.name]));
  const services = new Map(draft.services.rows.map((row) => [row.id, row.name]));
  const contributions = new Map(draft.savings.rows.map((row) => [row.id, row.name]));
  const accounts = new Map(draft.accounts.map((row) => [row.id, row.name]));
  for (const row of draft.services.rows) {
    if (!row.billId) {
      bills.set(`service:${row.id}`, row.name);
    }
  }
  return (
    <div className="space-y-3 text-sm wrap-anywhere">
      {plan.income.length > 0 && (
        <details open>
          <summary className="cursor-pointer font-semibold">Expected deposits</summary>
          {plan.income.map((item) => (
            <p key={item.id} className="mt-1">
              {income.get(item.id)} · {money(item.amount_cents)}
              {item.estimated ? " estimated for the month" : " per pay"} ·{" "}
              {item.pay_dates.join(", ")}
            </p>
          ))}
        </details>
      )}
      {plan.costs.length > 0 && (
        <details open>
          <summary className="cursor-pointer font-semibold">Planned costs</summary>
          {plan.costs.map((item) => (
            <p key={item.commitment_id} className="mt-1">
              {item.service_id ? services.get(item.service_id) : bills.get(item.bill_id ?? "")}
              {" · "}
              {money(item.amount_cents)}{" "}
              {item.frequency === "biweekly" ? "every two weeks" : item.frequency}
              {item.estimated && " (estimate)"}
              {item.frequency !== "monthly" &&
                ` · ${money(item.monthly_cents)} ${repeats(item.frequency) ? "this month" : "per month"}`}
            </p>
          ))}
        </details>
      )}
      {plan.obligations.length > 0 && (
        <details open>
          <summary className="cursor-pointer font-semibold">Payments this month</summary>
          {plan.obligations.map((item) => (
            <p key={`${item.kind}-${item.id}-${item.payment_number ?? 1}`} className="mt-1">
              {item.kind === "contribution" ? contributions.get(item.id) : bills.get(item.id)}
              {" · "}
              {item.due ?? "Due date unknown"} · {accounts.get(item.account_id)}
              {" · "}
              {item.remaining_cents === null
                ? "Awaiting statement"
                : `${money(item.remaining_cents)} still due`}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}

/** Show individual funding gaps even when the household has a combined surplus. */
function Funding({ draft, plan }: { draft: PlanDraft; plan: OnboardingReview }) {
  return (
    <div className="space-y-1 text-sm wrap-anywhere">
      {draft.accounts.map(({ id, name }) => {
        const account = plan.accounts[id];
        if (
          !account ||
          (!account.spending &&
            !account.known_remaining_cents &&
            !plan.obligations.some((item) => item.account_id === id))
        ) {
          return null;
        }
        return (
          <p key={id}>
            {name} ·{" "}
            {account.verified
              ? `${money(account.balance_cents)} on ${account.as_of}`
              : "Balance unknown"}
            {" · "}
            {money(account.known_remaining_cents)} known payments
            {account.shortfall_cents ? (
              <strong className="text-red-700">
                {" "}
                · Shortfall of {money(account.shortfall_cents)}
              </strong>
            ) : (
              account.available_cents === null && " · Incomplete"
            )}
          </p>
        );
      })}
    </div>
  );
}

/** Review the saved forecast separately from the dated cash position. */
export function ReviewPage({
  draft,
  plan,
  edit,
  pending,
}: {
  draft: PlanDraft;
  plan: OnboardingReview;
  edit: (page: ReviewIssue["page"]) => void;
  pending: boolean;
}) {
  return (
    <div className="space-y-4">
      <p className="font-semibold wrap-anywhere">
        {draft.household.name} · {monthLabel(plan.month)} · CAD
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-xl bg-emerald-50 p-4">
          <h3 className="mb-2 font-semibold">Monthly forecast</h3>
          <dl className="space-y-1">
            <Amount label="Expected income" value={plan.income_cents} />
            <Amount label="Planned costs" value={plan.costs_cents} />
            <Amount label="Planned savings" value={plan.planned_savings_cents} />
            <Amount label="Forecast after costs and savings" value={plan.forecast_cents} total />
          </dl>
          {plan.forecast_cents < 0 && (
            <p className="mt-2 text-sm font-semibold text-red-700">
              Forecast shortfall of {money(-plan.forecast_cents)}
            </p>
          )}
        </section>
        <section className="rounded-xl bg-paper p-4">
          <h3 className="mb-2 font-semibold">Cash on hand</h3>
          <dl className="space-y-1">
            <Amount label="Spending cash" value={plan.balance_cents} />
            <Amount label="Known bills still due" value={plan.known_remaining_bills_cents} />
            <Amount label="Savings still to transfer" value={plan.remaining_savings_cents} />
            <Amount label="Cash reserve" value={plan.reserve_cents} />
            <Amount label="Cash after bills and reserve" value={plan.available_cents} total />
          </dl>
          {plan.shortfall_cents ? (
            <p className="mt-2 text-sm font-semibold text-red-700">
              Cash shortfall of {money(plan.shortfall_cents)}
            </p>
          ) : (
            plan.available_cents === null && (
              <p className="mt-2 text-sm text-amber-800">
                A statement amount is missing. Cash after bills is incomplete.
              </p>
            )
          )}
        </section>
      </div>
      <Funding draft={draft} plan={plan} />
      <Schedule draft={draft} plan={plan} />
      <div className="flex flex-wrap gap-2">
        {Object.entries(sections).map(([page, label]) => (
          <Button key={page} disabled={pending} onClick={() => edit(page as ReviewIssue["page"])}>
            Edit {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Show the household that just committed and offer its next local dashboard actions. */
export function Finished({ plan }: { plan: FinishedPlan }) {
  return (
    <>
      <p className="wrap-anywhere">
        {plan.name} · {plan.accounts} accounts · {plan.bills} bills · {plan.services} services
      </p>
      <p className="text-muted">Your plan has created no purchases.</p>
      {plan.awaiting_statements > 0 && (
        <p className="text-amber-800">
          Cash after bills is incomplete until you add the missing statement amounts.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          primary
          onClick={() => {
            window.location.hash = "overview";
          }}
        >
          Open dashboard
        </Button>
        <Button
          onClick={() => {
            window.location.hash = "monthly";
          }}
        >
          View Monthly
        </Button>
      </div>
    </>
  );
}
