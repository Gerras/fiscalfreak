import { money } from "../utils";
import type { totals } from "./monthlyTotals";

/** Display known subtotals while withholding cash results that depend on missing amounts. */
export function CashPosition({ summary }: { summary: ReturnType<typeof totals> }) {
  const { endLeft, midLeft, due, mid, incomplete, missingMid } = summary;
  return (
    <section aria-live="polite" className="rounded-2xl bg-emerald-950 p-5 text-white sm:p-6">
      <p id="end-label" className="text-sm text-emerald-100">
        {endLeft != null && endLeft < 0 ? "Shortfall" : "Left"} after bills and reserve
      </p>
      <strong
        id="end-left"
        className={`mt-1 block text-3xl font-semibold tracking-tight ${endLeft != null && endLeft < 0 ? "text-orange-200" : ""}`}
      >
        {money(endLeft)}
      </strong>
      <dl className="mt-5 space-y-3 text-sm">
        <div className="flex items-center justify-between gap-2 border-b border-emerald-800 pb-4">
          <dt id="mid-label">
            {midLeft != null && midLeft < 0 ? "Shortfall" : "Left"} by the 15th
          </dt>
          <dd
            id="mid-left"
            className={`font-semibold ${midLeft != null && midLeft < 0 ? "text-orange-200" : ""}`}
          >
            {money(midLeft)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Due by the 15th</dt>
          <dd id="mid-due" className="font-semibold">
            {money(mid)}
            {missingMid && " + ?"}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Still due this month</dt>
          <dd id="end-due" className="font-semibold">
            {money(due)}
            {incomplete && " + ?"}
          </dd>
        </div>
      </dl>
      {incomplete && (
        <p id="missing-bills" className="mt-3 text-sm text-orange-200">
          Enter the missing amounts still due to finish the calculation.
        </p>
      )}
    </section>
  );
}
