import type { MonthlyData, MonthlyPlan, MonthlySnapshot } from "../api/generated";
import { describeDays, paymentDays } from "../forms/schedule";
import { money, monthLabel } from "../utils.ts";

/** Explicit edits for one month. */
export type Overrides = MonthlyPlan["plan"];
/** Effective bill settings and amounts, including unknown values. */
export type Fields = Record<string, number | boolean | null>;
/** Saved revisions by month. */
export type Plans = MonthlyData["plans"];
export const settings = { midmonth: "By the 15th", include: "Month total", carry: "Carry forward" };
export const labels: Record<string, string> = {
  amount: "Full month",
  remaining: "Still due",
  cash: "Cash",
  reserve: "Reserve",
  ...settings,
};

/** Apply historical payment confirmations only to their original months. */
export function isConfirmed(source: MonthlySnapshot, month: string) {
  return (
    !!source.paidThrough && month <= source.paidThrough && Object.hasOwn(source.history, month)
  );
}

/** Prefer linked bill indices and accept legacy names only when they identify one card bill. */
function statementsFor(source: MonthlySnapshot, month: string, position: number) {
  const { card, index } = source.billDefaults[position];
  if (!card) {
    return [];
  }
  const name = source.names[position];
  const unique = source.names.every(
    (other, i) => i === position || other !== name || !source.billDefaults[i].card,
  );
  return source.statements.filter((s) => {
    const matched = s.billIndex != null ? s.billIndex === index : unique && s.card === name;
    return matched && s.due.startsWith(month);
  });
}

/** Resolve bill defaults and the most recent balance applicable to the selected month. */
export function defaultPlan(source: MonthlySnapshot, plans: Plans, month: string) {
  const importedMonth = source.asOf.slice(0, 7);
  const imported = source.history[month]?.slice(0, -1) ?? [];
  const local = source.billMonths[month];
  const confirmed = isConfirmed(source, month);
  const pastPlans = Object.keys(plans)
    .filter((key) => key < month)
    .sort()
    .reverse();
  const pastMonths = [
    ...new Set([...Object.keys(source.history), ...Object.keys(source.billMonths), ...pastPlans]),
  ]
    .filter((key) => key < month)
    .sort()
    .reverse();
  /** Carry forward the most recent explicit default. */
  function previous(key: string, fallback: number | boolean | null) {
    const prior = pastPlans.find((m) => Object.hasOwn(plans[m].plan, key));
    return prior ? plans[prior].plan[key] : fallback;
  }

  const lastDate = Object.keys(source.balances)
    .filter((day) => day.slice(0, 7) <= month)
    .sort()
    .at(-1);
  const useImport =
    month >= importedMonth && source.cash != null && (!lastDate || lastDate <= source.asOf);
  const balanceDate = useImport ? source.asOf : lastDate;
  const balanceLabel = source.spendingCash ? "Spending cash" : "Bank balance";
  const cashSource = balanceDate ? `${balanceLabel} · ${balanceDate}` : "Balance unavailable";
  const bankBalance = lastDate ? source.balances[lastDate] : null;
  const base: Fields = {
    reserve: previous("reserve", source.reserve),
    cash: useImport ? source.cash : bankBalance,
  };
  const notes: string[] = [];
  const warnings: string[] = [];
  let missingStatement = false;
  source.names.forEach((_, position) => {
    const defaults = source.billDefaults[position];
    const i = defaults.index;
    const schedule = defaults.schedule;
    const days = schedule && month >= schedule.start ? paymentDays(month, schedule) : [];
    const saved = local?.[i];
    const card = defaults.card;
    base[`midmonth-${i}`] = previous(`midmonth-${i}`, defaults.midmonth);
    base[`include-${i}`] = previous(
      `include-${i}`,
      defaults.include && (!defaults.excludeFrom || month < defaults.excludeFrom),
    );
    base[`carry-${i}`] = !schedule && previous(`carry-${i}`, defaults.carry);
    // An annual or quarterly bill may have no occurrence in the initial plan.
    if (
      !saved &&
      imported.length === 0 &&
      (month === source.initialMonth || (schedule && month < schedule.start)) &&
      !card
    ) {
      notes.push("Not due this month");
      return;
    }
    let amount = saved ? saved.amount : (imported[i] ?? null);
    let note = saved?.due ? `Due ${saved.due}` : "";
    if (schedule && days.length > 0 && (saved || amount == null)) {
      amount ??= schedule.amount * days.length;
      note = `Due ${describeDays(month, days)} · ${money(schedule.amount)} each`;
    }
    const matches = statementsFor(source, month, position);
    const statement = matches.length === 1 ? matches[0] : undefined;
    if (statement) {
      if (!saved || saved.awaitingStatement) {
        amount = saved?.amount ?? statement.amount;
      }
      if ((!saved && statement.billIndex != null) || (saved?.awaitingStatement && !saved.due)) {
        base[`midmonth-${i}`] = Number(statement.due.slice(-2)) <= 15;
      }
      note = `Statement · due ${statement.due}`;
      if ((plans[month]?.plan[`amount-${i}`] ?? amount) !== statement.amount) {
        note += ` · PDF balance ${money(statement.amount)}`;
      }
      if (imported[i] != null && imported[i] !== amount) {
        note += ` · Imported ${money(imported[i])}`;
      }
    } else if (card && (!saved || saved.awaitingStatement || matches.length > 0)) {
      missingStatement = true;
      note = matches.length > 0 ? "Conflicting PDFs" : "Awaiting statement";
    }
    if (!saved && amount == null && base[`carry-${i}`] && month >= importedMonth) {
      for (const key of pastMonths) {
        const prior =
          plans[key]?.plan[`amount-${i}`] ??
          source.billMonths[key]?.[i]?.amount ??
          source.history[key]?.slice(0, -1)[i];
        if (typeof prior === "number") {
          amount = prior;
          note = `Carried from ${monthLabel(key)}`;
          break;
        }
      }
    }
    base[`amount-${i}`] = amount;
    let remaining = amount;
    if (saved && !(saved.awaitingStatement && statement && saved.remaining == null)) {
      remaining = saved.remaining;
    } else if (month === importedMonth) {
      // Only an imported full amount gives a blank legacy current entry its original meaning.
      remaining = source.remaining[i] ?? (imported[i] == null ? amount : 0);
    }
    base[`remaining-${i}`] = confirmed ? 0 : remaining;
    notes.push(note);
  });
  if (missingStatement && !confirmed && (source.asOf || local)) {
    warnings.push("Missing or unclear card statements. Using saved amounts where available.");
  }
  if (source.skipped) {
    warnings.push(`${source.skipped} unreadable or unrecognized statement PDF(s).`);
  }
  if (balanceDate && balanceDate.slice(0, 7) < month) {
    warnings.push("Cash is from an earlier month. Check the balance.");
  }
  if (month < importedMonth && !confirmed && !local) {
    warnings.push(
      "Historical plan. Only full bill amounts were imported. Payment status is unknown.",
    );
  }
  return { base, cashSource, confirmed, notes, warnings };
}

/** Keep explicit edits separate from defaults and adjust fully outstanding amounts together. */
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
