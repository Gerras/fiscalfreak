import type { MonthlySnapshot } from "../src/api/generated";
/** Fresh synthetic snapshot for monthly calculations and editor tests. */
export function snapshot(): MonthlySnapshot {
  return {
    billMonths: {},
    contributions: {},
    spendingCash: false,
    initialMonth: null,
    firstMonth: "2026-11",
    asOf: "2026-12-14",
    cash: 100000,
    reserve: 25000,
    paidThrough: "2026-11",
    names: [
      "Card A",
      "Rent",
      "Utilities",
      "Phone",
      "Internet",
      "Card B",
      "Card C",
      "Insurance",
      "Childcare",
    ],
    billDefaults: Array.from({ length: 9 }, (_, index) => ({
      index,
      spending: true,
      card: [0, 5, 6].includes(index),
      midmonth: index < 7,
      include: index !== 2,
      carry: ![0, 5, 6].includes(index),
      excludeFrom: null,
    })),
    remaining: [null, null, null, null, null, null, null, 300, 500],
    history: {
      "2026-11": [1200, 4000, 600, 500, 400, 300, 200, 300, 500, 7400],
      "2026-12": [1200, 4000, 600, 500, 400, 300, 200, 300, 500, 7400],
    },
    balances: { "2026-12-10": 50000 },
    statements: [],
    skipped: 0,
  };
}

/** An initial household plan with no imported history or outstanding bills. */
export function localPlan(): MonthlySnapshot {
  return {
    firstMonth: "2027-03",
    asOf: "",
    cash: null,
    reserve: 50000,
    spendingCash: true,
    initialMonth: "2027-03",
    balances: { "2027-03-10": 300000 },
    names: [],
    billDefaults: [],
    billMonths: {},
    contributions: {},
    remaining: [],
    history: {},
    statements: [],
    skipped: 0,
  };
}
