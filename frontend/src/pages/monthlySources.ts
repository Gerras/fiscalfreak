import type { BillDefaults, MonthlySnapshot } from "../api/generated";

/** Apply historical payment confirmations only to their original months. */
export function isConfirmed(source: MonthlySnapshot, month: string) {
  return (
    !!source.paidThrough && month <= source.paidThrough && Object.hasOwn(source.history, month)
  );
}

/** Prefer a completed plan over an unconfirmed, partial import for its active months. */
export function importedHistory(source: MonthlySnapshot, month: string) {
  if (source.initialMonth && month >= source.initialMonth && !isConfirmed(source, month)) {
    return undefined;
  }
  return source.history[month];
}

/** Limit imported-only slots and newly added obligations to their respective months. */
export function billApplies(bill: BillDefaults, initialMonth: string | null, month: string) {
  if (bill.historicalOnly && initialMonth && month >= initialMonth) {
    return false;
  }
  return !bill.activeFrom || month >= bill.activeFrom;
}

/** Prefer linked bill indices and accept legacy names only when they identify one card bill. */
export function statementsFor(source: MonthlySnapshot, month: string, position: number) {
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
