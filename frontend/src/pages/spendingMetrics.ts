import type { DayMatch, Period } from "../api/generated";
import { amountChange, previousMonth } from "../utils.ts";

export type TransactionFilter = {
  day: string;
  category: string;
  merchant: string;
  account: string;
  search: string;
};

export function selectDay(match: DayMatch | undefined, filters: TransactionFilter, day: string) {
  const { category, merchant } = filters;
  if (!day) {
    return { day, category, merchant };
  }
  // Prefer category if both are available that day but never together.
  const keepCategory = category && match?.category;
  return {
    day,
    category: keepCategory ? category : "",
    merchant: (keepCategory ? match?.both : match?.merchant) ? merchant : "",
  };
}

export function dailyAmounts(period: Period, totals: Record<string, number>) {
  const days = [];
  const date = new Date(period.start);
  const end = new Date(period.end);
  while (date <= end) {
    const key = date.toISOString().slice(0, 10);
    days.push({ key, total: totals[key] ?? 0, empty: !Object.hasOwn(totals, key) });
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return days;
}

export function spendingStats(
  periods: Record<string, Period>,
  month: string,
  today: string,
  days: ReturnType<typeof dailyAmounts>,
  loaded: boolean,
) {
  const period = periods[month];
  const open = today <= period.end;
  const elapsed = open ? days.filter((day) => day.key <= today) : days;
  // A loaded export can contain future-dated entries. Use only spending through today.
  const net = open ? elapsed.reduce((sum, day) => sum + day.total, 0) : period.total;
  const average = elapsed.length > 0 && (!open || loaded) ? net / elapsed.length : null;
  const previous = previousMonth(month);
  const prior = periods[previous];
  const comparison =
    !open && prior
      ? {
          ...amountChange(prior.total, period.total),
          previous,
          partial: !period.complete || !prior.complete,
        }
      : null;
  return { average, count: elapsed.length, open, comparison };
}
