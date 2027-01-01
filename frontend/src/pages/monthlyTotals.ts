import type { MonthlySnapshot } from "../api/generated";
import { paymentDays } from "../forms/schedule";
import type { Fields } from "./monthlyPlan";
import { billApplies, isConfirmed } from "./monthlySources";

/** Count full amounts once and subtract only outstanding obligations funded by spending cash. */
export function totals(fields: Fields, source: MonthlySnapshot, month: string) {
  let due = 0,
    mid = 0,
    total = 0;
  let incomplete = false,
    missingMid = false,
    missingTotal = false;
  const confirmed = isConfirmed(source, month);
  for (const bill of source.billDefaults) {
    const { index: i, spending, schedule } = bill;
    if (!billApplies(bill, source.initialMonth, month) || !Object.hasOwn(fields, `amount-${i}`)) {
      continue;
    }
    const amount = fields[`amount-${i}`] as number | null;
    const remaining = fields[`remaining-${i}`] as number | null;
    if (fields[`include-${i}`]) {
      total += amount ?? 0;
      if (amount == null && !confirmed) {
        missingTotal = true;
      }
    }
    if (!spending) {
      continue;
    }
    due += remaining ?? 0;
    if (remaining == null) {
      incomplete = true;
    }
    const saved = source.billMonths[month]?.[i];
    if (saved?.awaitingStatement && !saved.due && remaining == null) {
      missingMid = true;
    }
    if (fields[`midmonth-${i}`]) {
      // Payments already made settle the oldest dates first, as in setup.
      const later =
        schedule && schedule.frequency !== "monthly" && month >= schedule.start
          ? paymentDays(month, schedule).filter((day) => day > 15).length * schedule.amount
          : 0;
      mid += Math.max(0, (remaining ?? 0) - later);
      if (remaining == null) {
        missingMid = true;
      }
    }
  }
  for (const contribution of source.contributions[month] ?? []) {
    if (contribution.spending) {
      due += contribution.remaining;
      if (Number(contribution.due.slice(-2)) <= 15) {
        mid += contribution.remaining;
      }
    }
  }
  const available =
    typeof fields.cash === "number" && typeof fields.reserve === "number"
      ? fields.cash - fields.reserve
      : null;
  return {
    due,
    mid,
    total,
    incomplete,
    missingMid,
    missingTotal,
    endLeft: available != null && !incomplete ? available - due : null,
    midLeft: available != null && !missingMid ? available - mid : null,
  };
}
