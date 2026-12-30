import type { BillDraft, IncomeDraft } from "../api/generated";
import { cadToCents, planAmount, requiredDate } from "../forms/drafts";

export { planAmount };

const frequencyMonths = { monthly: 1, quarterly: 3, annual: 12 };

/** Never treat a missing or invalid outstanding amount as paid. */
export function remainingError(value: string, amount: string) {
  const remaining = cadToCents(value);
  const total = cadToCents(amount);
  if (remaining != null && total != null && remaining > total) {
    return "Enter no more than the full amount.";
  }
  return planAmount({ value });
}

/** Allow day 31 for the last day of shorter months. */
export function payDayError({ value }: { value: string }) {
  if (!/^(?:0?[1-9]|[12]\d|3[01])$/.test(value)) {
    return "Enter a day from 1 to 31.";
  }
}

/** Weekly and biweekly pay use an anchor date. Irregular estimates may be undated. */
export function paydayError(
  value: string,
  frequency: IncomeDraft["frequency"],
  firstMonth: string,
) {
  if (frequency === "irregular") {
    if (!value) {
      return;
    }
    if (!value.startsWith(firstMonth)) {
      return "Choose a payday in the first planning month.";
    }
  }
  return requiredDate({ value });
}

/** Show the first billing cycle as calendar dates, independent of today's date. */
export function dueWindow(frequency: BillDraft["frequency"], firstMonth: string) {
  const start = new Date(`${firstMonth}-01T00:00:00Z`);
  if (!Number.isFinite(start.getTime())) {
    return "the first billing period";
  }
  const end = new Date(start);
  end.setUTCMonth(start.getUTCMonth() + (frequency ? frequencyMonths[frequency] : 1), 0);
  const display = new Intl.DateTimeFormat("en-CA", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return `${display.format(start)} through ${display.format(end)}`;
}

/** Check the next due date against the first billing cycle. */
export function dueError(value: string, frequency: BillDraft["frequency"], firstMonth: string) {
  const error = requiredDate({ value });
  if (error) {
    return error;
  }
  const months = frequency ? frequencyMonths[frequency] : 1;
  const offset =
    (Number(value.slice(0, 4)) - Number(firstMonth.slice(0, 4))) * 12 +
    Number(value.slice(5, 7)) -
    Number(firstMonth.slice(5, 7));
  if (offset < 0 || offset >= months) {
    return `Enter a date from ${dueWindow(frequency, firstMonth)}. A past date is fine.`;
  }
}
