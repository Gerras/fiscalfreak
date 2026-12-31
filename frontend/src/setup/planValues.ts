import type { BillDraft, IncomeDraft, ServiceDraft } from "../api/generated";
import { cadDraft, cadToCents, planAmount, requiredDate } from "../forms/drafts";
import { paymentDays, repeats, validDay } from "../forms/schedule";

export { planAmount };

/** The recurring register supports costs billed at most once per month. */
export function canLinkBill(row: BillDraft) {
  return row.cardIds.length === 0 && !repeats(row.frequency);
}

/** Calculate the month's total from one payment without rounding through dollars. */
export function billTotal(amount: string, count: number) {
  const cents = cadToCents(amount);
  return cents == null || !Number.isSafeInteger(cents * count) || !count
    ? ""
    : cadDraft(cents * count);
}

/** Check costs against the month in which cash is actually due. */
export function costError(row: BillDraft | ServiceDraft, firstMonth: string, card = false) {
  const amount = planAmount({ value: row.amount });
  if (amount) {
    return amount;
  }
  if (card) {
    return row.due || row.remaining ? "Check the card payment details." : undefined;
  }
  if ("cardIds" in row && repeats(row.frequency)) {
    return repeatedBillError(row, firstMonth);
  }
  const date = dueError(row.due, row.frequency, firstMonth);
  if (date) {
    return date;
  }
  if (!row.due.startsWith(firstMonth)) {
    return row.remaining ? "Clear the remaining amount for a later bill." : undefined;
  }
  return remainingError(row.remaining, row.amount);
}

/** Validate the schedule and outstanding balance together, including on resume. */
function repeatedBillError(row: BillDraft, month: string) {
  const count = paymentDays(month, row).length;
  if (count === 0 || (row.frequency === "twice-monthly" ? row.due : row.day || row.secondDay)) {
    return "Check the payment days for this bill.";
  }
  const total = billTotal(row.amount, count);
  return planAmount({ value: total }) || remainingError(row.remaining, total);
}

const frequencyMonths = {
  monthly: 1,
  quarterly: 3,
  annual: 12,
  weekly: 1,
  biweekly: 1,
  "twice-monthly": 1,
};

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
  if (!validDay(value)) {
    return "Enter a day from 1 to 31.";
  }
}

/** Weekly and biweekly pay use an anchor date. Irregular estimates may be undated. */
export function paydayError(
  value: string,
  frequency: IncomeDraft["frequency"],
  firstMonth: string,
) {
  if (frequency === "weekly" && requiredDate({ value })) {
    return "Choose the weekday you get paid.";
  }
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

/** Share the same inclusive calendar months across the picker and typed-date validation. */
export function billingRange(frequency: BillDraft["frequency"], firstMonth: string) {
  if (requiredDate({ value: `${firstMonth}-01` })) {
    return;
  }
  const end = new Date(`${firstMonth}-01`);
  end.setUTCMonth(end.getUTCMonth() + (frequency ? frequencyMonths[frequency] : 1), 0);
  return {
    first: firstMonth,
    last: end.getUTCFullYear() > 9999 ? "9999-12" : end.toISOString().slice(0, 7),
  };
}

/** Show the first billing cycle as calendar dates, independent of today's date. */
export function dueWindow(frequency: BillDraft["frequency"], firstMonth: string) {
  const range = billingRange(frequency, firstMonth);
  if (!range) {
    return "the first billing period";
  }
  const start = new Date(`${range.first}-01`);
  const end = new Date(`${range.last}-01`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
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
  const range = billingRange(frequency, firstMonth);
  const month = value.slice(0, 7);
  if (!range || month < range.first || month > range.last) {
    return `Enter a date from ${dueWindow(frequency, firstMonth)}. A past date is fine.`;
  }
}
