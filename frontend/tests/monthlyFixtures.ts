import type {
  BillDefaults,
  BillMonth,
  BillSchedule,
  MonthlyContribution,
  MonthlyData,
  MonthlyPlan,
  MonthlySnapshot,
  Statement,
} from "../src/api/generated";

/** An initial household plan with no imported history or outstanding bills. */
export function createMonthlySnapshot(overrides: Partial<MonthlySnapshot> = {}): MonthlySnapshot {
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
    ...overrides,
  };
}

/** Create the settings for one spending bill. */
export function createBillDefaults(overrides: Partial<BillDefaults> = {}): BillDefaults {
  return {
    index: 0,
    spending: true,
    card: false,
    midmonth: false,
    include: true,
    carry: false,
    excludeFrom: null,
    ...overrides,
  };
}

/** Create a fortnightly mortgage whose first March payment falls on a Monday. */
export function createBillSchedule(overrides: Partial<BillSchedule> = {}): BillSchedule {
  return {
    frequency: "biweekly",
    start: "2027-03",
    amount: 100000,
    due: "2027-03-01",
    day: "",
    secondDay: "",
    ...overrides,
  };
}

/** Create the current month's unpaid rent. */
export function createBillMonth(overrides: Partial<BillMonth> = {}): BillMonth {
  return {
    amount: 150000,
    remaining: 150000,
    due: "2027-03-12",
    awaitingStatement: false,
    ...overrides,
  };
}

/** Create an outstanding transfer from spending cash. */
export function createMonthlyContribution(
  overrides: Partial<MonthlyContribution> = {},
): MonthlyContribution {
  return {
    id: "transfer",
    name: "Savings",
    due: "2027-03-20",
    spending: true,
    remaining: 20000,
    ...overrides,
  };
}

/** Create a statement matching the first imported card. */
export function createStatement(overrides: Partial<Statement> = {}): Statement {
  return { card: "Card A", due: "2026-12-22", amount: 355, ...overrides };
}

/** Create an imported snapshot with two months of history. */
export function createImportedMonthlySnapshot(
  overrides: Partial<MonthlySnapshot> = {},
): MonthlySnapshot {
  return createMonthlySnapshot({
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
    billDefaults: Array.from({ length: 9 }, (_, index) =>
      createBillDefaults({
        index,
        card: [0, 5, 6].includes(index),
        midmonth: index < 7,
        include: index !== 2,
        carry: ![0, 5, 6].includes(index),
      }),
    ),
    remaining: [null, null, null, null, null, null, null, 300, 500],
    history: {
      "2026-11": [1200, 4000, 600, 500, 400, 300, 200, 300, 500, 7400],
      "2026-12": [1200, 4000, 600, 500, 400, 300, 200, 300, 500, 7400],
    },
    balances: { "2026-12-10": 50000 },
    ...overrides,
  });
}

/** Create a saved month with no local changes. */
export function createMonthlyPlan(overrides: Partial<MonthlyPlan> = {}): MonthlyPlan {
  return { revision: 0, plan: {}, ...overrides };
}

/** Create the editor response with imported history and no saved months. */
export function createMonthlyData(overrides: Partial<MonthlyData> = {}): MonthlyData {
  return { snapshot: createImportedMonthlySnapshot(), plans: {}, ...overrides };
}
