import type { IncomeDraft } from "../api/generated";
import { requiredDate } from "../forms/drafts";
import { describeDays, paymentDays } from "../forms/schedule";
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

/** Show which dates the chosen schedule produces before the user leaves Income. */
export function PayPreview({ source, month }: { source: IncomeDraft; month: string }) {
  const days = paymentDays(month, { ...source, due: source.payday });
  if (days.length === 0) {
    return null;
  }
  return (
    <p
      aria-live="polite"
      className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-brand sm:col-span-2"
    >
      <strong>Paydays in {monthLabel(month)}</strong> · {describeDays(month, days)}
    </p>
  );
}
