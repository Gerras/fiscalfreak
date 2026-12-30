import type { IncomeDraft } from "../api/generated";
import { requiredDate } from "../forms/drafts";
import { monthLabel } from "../utils";
import { payDayError } from "./planValues";

/** Include saved values from older text fields so an unfinished draft stays visible. */
export function PayDayOptions({ value }: { value: string }) {
  return (
    <>
      <option value="">Choose a day</option>
      {value && (payDayError({ value }) || value.startsWith("0")) && (
        <option value={value}>{value}</option>
      )}
      {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
        <option key={day} value={day}>
          {day === 31 ? "Last day of the month" : day}
        </option>
      ))}
    </>
  );
}

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Map a weekday to its first occurrence while preserving an existing weekly anchor. */
export function WeekdayOptions({ month, value }: { month: string; value: string }) {
  const first = new Date(`${month}-01`).getUTCDay();
  const saved = requiredDate({ value }) ? undefined : new Date(value).getUTCDay();
  return (
    <>
      <option value="">Choose a weekday</option>
      {value && saved === undefined && (
        <option value={value} disabled>
          {value}
        </option>
      )}
      {weekdayNames.map((name, day) => {
        const date = 1 + ((day - first + 7) % 7);
        const iso = saved === day ? value : `${month}-0${date}`;
        return (
          <option key={name} value={iso}>
            {name}
          </option>
        );
      })}
    </>
  );
}

/** Mirror pay_dates for the planning month, including dates before the chosen payday. */
function depositDays({ frequency, day, secondDay, payday }: IncomeDraft, first: Date) {
  const end = new Date(first);
  end.setUTCMonth(first.getUTCMonth() + 1, 0);
  const last = end.getUTCDate();
  if (frequency === "monthly" || frequency === "twice-monthly") {
    const days = frequency === "monthly" ? [day] : [day, secondDay];
    if (
      days.some((value) => payDayError({ value })) ||
      (days.length === 2 && Number(day) === Number(secondDay))
    ) {
      return [];
    }
    return days.map((value) => Math.min(Number(value), last)).sort((a, b) => a - b);
  }
  if ((frequency !== "weekly" && frequency !== "biweekly") || requiredDate({ value: payday })) {
    return [];
  }
  const interval = frequency === "weekly" ? 7 : 14;
  const offset = (Date.parse(payday) - first.getTime()) / 86_400_000;
  const start = 1 + (((offset % interval) + interval) % interval);
  const days = [];
  for (let date = start; date <= last; date += interval) {
    days.push(date);
  }
  return days;
}

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

/** Show which dates the chosen schedule produces before the user leaves Income. */
export function PayPreview({ source, month }: { source: IncomeDraft; month: string }) {
  const first = new Date(`${month}-01`);
  const days = depositDays(source, first);
  if (days.length === 0) {
    return null;
  }
  const labels = days.map((day) => `${weekday.format(first.setUTCDate(day))} ${day}`);
  return (
    <p
      aria-live="polite"
      className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-brand sm:col-span-2"
    >
      <strong>Paydays in {monthLabel(month)}</strong> · {labels.join(", ")}
    </p>
  );
}
