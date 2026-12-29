import type { MonthlySnapshot } from "../src/api/generated";
/** Fresh synthetic snapshot for monthly calculations and editor tests. */
export function snapshot(): MonthlySnapshot {
  return {
    sheetUrl: null,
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
