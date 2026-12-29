import type { MonthlyData, MonthlyPlan, MonthlySnapshot } from "../api/generated";
import { money, monthLabel } from "../utils.ts";

export type Overrides = MonthlyPlan["plan"];
export type Fields = Record<string, number | boolean | null>;
export type Plans = MonthlyData["plans"];
export const settings = { midmonth: "By the 15th", include: "Month total", carry: "Carry forward" };
export const labels: Record<string, string> = {
  amount: "Full month",
  remaining: "Still due",
  cash: "Chequing",
  reserve: "Reserve",
  ...settings,
};

export function isConfirmed(source: MonthlySnapshot, month: string) {
  return (
    !!source.paidThrough && month <= source.paidThrough && Object.hasOwn(source.history, month)
  );
}

/** Resolve bill defaults and the most recent balance applicable to the selected month. */
export function defaultPlan(source: MonthlySnapshot, plans: Plans, month: string) {
  const sheetMonth = source.asOf.slice(0, 7);
  const sheet = source.history[month] ?? [];
  const confirmed = isConfirmed(source, month);
  const pastPlans = Object.keys(plans)
    .filter((key) => key < month)
    .sort()
    .reverse();
  const pastMonths = [...new Set([...Object.keys(source.history), ...pastPlans])]
    .filter((key) => key < month)
    .sort()
    .reverse();
  function previous(key: string, fallback: number | boolean | null) {
    const prior = pastPlans.find((m) => Object.hasOwn(plans[m].plan, key));
    return prior ? plans[prior].plan[key] : fallback;
  }

  const lastDate = Object.keys(source.balances)
    .filter((day) => day.slice(0, 7) <= month)
    .sort()
    .at(-1);
  const useSheet =
    month >= sheetMonth && source.cash != null && (!lastDate || lastDate <= source.asOf);
  const balanceDate = useSheet ? source.asOf : lastDate;
  const bankSource = lastDate ? `Bank balance · ${lastDate}` : "Balance unavailable";
  const cashSource = useSheet ? `Sheet · ${source.asOf}` : bankSource;
  const bankBalance = lastDate ? source.balances[lastDate] : null;
  const base: Fields = {
    reserve: previous("reserve", source.reserve),
    cash: useSheet ? source.cash : bankBalance,
  };
  const notes: string[] = [];
  const warnings: string[] = [];
  let missingStatement = false;
  source.names.forEach((name, i) => {
    const defaults = source.billDefaults[i];
    const card = defaults.card;
    base[`midmonth-${i}`] = previous(`midmonth-${i}`, defaults.midmonth);
    base[`include-${i}`] = previous(
      `include-${i}`,
      defaults.include && (!defaults.excludeFrom || month < defaults.excludeFrom),
    );
    base[`carry-${i}`] = previous(`carry-${i}`, defaults.carry);
    let amount = sheet[i] ?? null;
    let note = amount == null ? "" : "Sheet";
    const matches = source.statements.filter((s) => s.card === name && s.due.startsWith(month));
    if (card && matches.length === 1) {
      amount = matches[0].amount;
      note = `Statement · due ${matches[0].due}`;
      if (sheet[i] != null && sheet[i] !== amount) {
        note += ` · Sheet ${money(sheet[i])}`;
      }
    } else if (card) {
      missingStatement = true;
      note =
        (matches.length > 0 ? "Conflicting PDFs" : "No PDF") + (amount == null ? "" : " · Sheet");
    }
    if (amount == null && base[`carry-${i}`] && month >= sheetMonth) {
      for (const key of pastMonths) {
        const prior = plans[key]?.plan[`amount-${i}`] ?? source.history[key]?.[i];
        if (typeof prior === "number") {
          amount = prior;
          note = `Carried from ${monthLabel(key)}`;
          break;
        }
      }
    }
    base[`amount-${i}`] = amount;
    // A blank current cell is settled only when a full bill exists on the sheet.
    const currentDue = source.remaining[i] ?? (sheet[i] == null ? amount : 0);
    const remaining = month === sheetMonth ? currentDue : amount;
    base[`remaining-${i}`] = confirmed ? 0 : remaining;
    notes.push(note);
  });
  if (missingStatement && !confirmed && source.asOf) {
    warnings.push("Missing or unclear card statements. Using sheet amounts where available.");
  }
  if (source.skipped) {
    warnings.push(`${source.skipped} unreadable or unrecognized statement PDF(s).`);
  }
  if (balanceDate && balanceDate.slice(0, 7) < month) {
    warnings.push("Chequing is from an earlier month. Check the balance.");
  }
  if (month < sheetMonth && !confirmed) {
    warnings.push(
      "Historical plan. Only full bill amounts were saved in the sheet. Payment status is unknown.",
    );
  }
  return { base, cashSource, confirmed, notes, warnings };
}

export function editField(
  base: Fields,
  edits: Overrides,
  key: string,
  next: number | boolean | null,
) {
  const updated = { ...edits };
  const value = (name: string) => updated[name] ?? base[name];
  const set = (name: string, newValue: number | boolean | null) => {
    if (newValue == null || newValue === base[name]) {
      delete updated[name];
    } else {
      updated[name] = newValue;
    }
  };
  const [field, index] = key.split("-");
  const due = `remaining-${index}`;
  if (field === "paid") {
    set(due, next ? 0 : value(`amount-${index}`));
  } else {
    const followsAmount = field === "amount" && value(due) === value(key) && value(due) !== 0;
    set(key, next);
    if (followsAmount) {
      set(due, value(key));
    }
  }
  return updated;
}

export function totals(fields: Fields, billCount: number, confirmed: boolean) {
  let due = 0,
    mid = 0,
    total = 0;
  let incomplete = false,
    missingMid = false,
    missingTotal = false;
  for (let i = 0; i < billCount; i++) {
    const amount = fields[`amount-${i}`] as number | null;
    const remaining = fields[`remaining-${i}`] as number | null;
    if (fields[`include-${i}`]) {
      total += amount ?? 0;
      if (amount == null && !confirmed) {
        missingTotal = true;
      }
    }
    due += remaining ?? 0;
    if (remaining == null) {
      incomplete = true;
    }
    if (fields[`midmonth-${i}`]) {
      mid += remaining ?? 0;
      if (remaining == null) {
        missingMid = true;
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
