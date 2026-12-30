import type { AnyFieldApi } from "@tanstack/react-form";

/** Recheck touched inputs when a row moves and its indexed fields remount. */
export function rowValidators(validate: (input: { value: string }) => string | undefined) {
  return {
    onChange: validate,
    onMount: ({ value, fieldApi }: { value: string; fieldApi: AnyFieldApi }) =>
      fieldApi.state.meta.isTouched ? validate({ value }) : undefined,
  };
}

/** Format persisted integer cents without rounding through floating-point dollars. */
export function cadDraft(cents: number | null): string {
  if (cents === null) {
    return "";
  }
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError("Expected whole cents");
  }
  const digits = String(Math.abs(cents)).padStart(3, "0");
  return `${(cents < 0 ? "-" : "") + digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Return null for blank, undefined for invalid or unfinished, and exact cents otherwise. */
export function cadToCents(draft: string): number | null | undefined {
  if (draft === "") {
    return null;
  }
  const match = /^(-?)(\d*)(?:\.(\d{1,2}))?$/.exec(draft);
  if (!match || (!match[2] && !match[3])) {
    return undefined;
  }
  const cents = Number(match[1] + match[2] + (match[3] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents || 0 : undefined;
}

/** Require a complete amount while allowing an explicit zero. */
export function requiredCad({ value }: { value: string }) {
  const cents = cadToCents(value);
  if (cents === null) {
    return "Enter an amount in CAD.";
  }
  if (cents === undefined) {
    return "Enter a valid amount with up to two decimal places.";
  }
}

const maxAmountCents = 10 ** 12;
/** Apply the calculation engine's non-negative CAD range to each obligation. */
export function planAmount({ value }: { value: string }) {
  const error = requiredCad({ value });
  if (error) {
    return error;
  }
  const cents = cadToCents(value);
  if (cents != null && cents < 0) {
    return "Enter a non-negative amount.";
  }
  if (cents != null && cents > maxAmountCents) {
    return "Enter no more than $10,000,000,000.";
  }
}

/** Check a calendar date without a local time zone or rollover into the next month. */
export function requiredDate({ value }: { value: string }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) {
    return "Enter a date in YYYY-MM-DD format.";
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return "Enter a valid calendar date.";
  }
}
