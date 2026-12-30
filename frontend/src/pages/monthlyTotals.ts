import type { MonthlySnapshot } from "../api/generated";
import { type Fields, isConfirmed } from "./monthlyPlan";

/** Count full amounts once and subtract only outstanding obligations funded by spending cash. */
export function totals(fields: Fields, source: MonthlySnapshot, month: string) {
  let due = 0,
    mid = 0,
    total = 0;
  let incomplete = false,
    missingMid = false,
    missingTotal = false;
  const confirmed = isConfirmed(source, month);
  for (const { index: i, spending } of source.billDefaults) {
    if (!Object.hasOwn(fields, `amount-${i}`)) {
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
      mid += remaining ?? 0;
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
