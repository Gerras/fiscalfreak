import type { Period } from "./api/generated";

const currency = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const monthFormat = new Intl.DateTimeFormat("en-CA", { month: "short", year: "numeric" });

export function money(cents: number | null | undefined) {
  return cents == null ? "—" : currency.format(cents / 100);
}

export function display(cents: number | null | undefined) {
  return cents == null ? "" : (cents / 100).toFixed(2);
}

export function monthLabel(month: string) {
  return monthFormat.format(new Date(`${month}-01T12:00:00`));
}

export function localMonth(today = new Date()) {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
}

export function previousMonth(month: string) {
  const previous = new Date(`${month}-01T00:00:00Z`);
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  return previous.toISOString().slice(0, 7);
}

export function amountChange(before: number, after: number) {
  const cents = after - before;
  const percent =
    before > 0 ? `${(cents >= 0 ? "+" : "") + ((cents / before) * 100).toFixed(1)}%` : "";
  return { cents, percent };
}

export function periodChange(
  periods: Record<string, Period>,
  month: string,
  amount: (period: Period) => number,
) {
  const prior = periods[previousMonth(month)];
  const current = periods[month];
  if (!current?.complete || !prior?.complete) {
    return null;
  }
  return amountChange(amount(prior), amount(current));
}

export function saveError(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "detail" in error &&
    typeof error.detail === "string" &&
    error.detail.includes("another tab")
  ) {
    return "Another tab saved changes. Reload before editing again.";
  }
  return "Save failed. Check your entries and try again.";
}
