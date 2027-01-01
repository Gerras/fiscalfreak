import type { BillDraft, BillSchedule } from "../api/generated";
import { requiredDate } from "./drafts";

/** Distinguish a repeating bill from a single payment in a billing period. */
export function repeats(
  frequency: string,
): frequency is Exclude<BillSchedule["frequency"], "monthly"> {
  return frequency === "weekly" || frequency === "biweekly" || frequency === "twice-monthly";
}

/** Accept all calendar day choices, including the last day of shorter months. */
export function validDay(value: string) {
  return /^(?:0?[1-9]|[12]\d|3[01])$/.test(value);
}

/** Match the server’s calendar rules, including payments before the chosen date. */
export function paymentDays(
  month: string,
  {
    frequency,
    day = "",
    secondDay = "",
    due,
  }: {
    frequency: BillDraft["frequency"] | "irregular";
    day?: string;
    secondDay?: string;
    due: string;
  },
) {
  const first = new Date(`${month}-01`);
  const end = new Date(first);
  end.setUTCMonth(first.getUTCMonth() + 1, 0);
  const last = end.getUTCDate();
  if (frequency === "monthly" || frequency === "twice-monthly") {
    const days = frequency === "monthly" ? [day] : [day, secondDay];
    if (
      days.some((value) => !validDay(value)) ||
      (days.length === 2 && Number(day) === Number(secondDay))
    ) {
      return [];
    }
    return days.map((value) => Math.min(Number(value), last)).sort((a, b) => a - b);
  }
  if ((frequency !== "weekly" && frequency !== "biweekly") || requiredDate({ value: due })) {
    return [];
  }
  const interval = frequency === "weekly" ? 7 : 14;
  const offset = (Date.parse(due) - first.getTime()) / 86_400_000;
  const start = 1 + (((offset % interval) + interval) % interval);
  const days = [];
  for (let date = start; date <= last; date += interval) {
    days.push(date);
  }
  return days;
}

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

/** Render recurring payments in the selected month without shifting dates in local time. */
export function describeDays(month: string, days: number[]) {
  const first = new Date(`${month}-01`);
  return days.map((day) => `${weekday.format(first.setUTCDate(day))} ${day}`).join(", ");
}
