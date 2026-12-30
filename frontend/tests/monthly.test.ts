import { assert, test } from "vitest";
import type { MonthlySnapshot } from "../src/api/generated";
import { defaultPlan, editField } from "../src/pages/monthlyPlan.ts";
import { totals } from "../src/pages/monthlyTotals.ts";
import {
  createBillDefaults,
  createBillMonth,
  createImportedMonthlySnapshot,
  createMonthlyContribution,
  createMonthlyPlan,
  createMonthlySnapshot,
  createStatement,
} from "./monthlyFixtures";

test("cash, mid-month and history totals use their own bill settings", () => {
  const source = createImportedMonthlySnapshot();
  const { base } = defaultPlan(source, {}, "2026-12");
  const amounts = totals(base, source, "2026-12");
  assert.equal(amounts.due, 800);
  assert.equal(amounts.mid, 0);
  assert.equal(amounts.total, 7400);
  assert.equal(amounts.endLeft, 74200);
  assert.equal(amounts.midLeft, 75000);
  const changes = editField(base, {}, "paid-7", true);
  assert.deepEqual(changes, { "remaining-7": 0 });
  assert.equal(totals({ ...base, ...changes }, source, "2026-12").endLeft, 74500);
  assert.deepEqual(editField(base, changes, "paid-7", false), {});
});

test("confirmed prior payments leave nothing due", () => {
  const source = createImportedMonthlySnapshot();
  const prior = defaultPlan(source, {}, "2026-11");
  assert.equal(prior.confirmed, true);
  assert.equal(totals(prior.base, source, "2026-11").due, 0);
});

test("the newest bank balance replaces imported cash", () => {
  const source = createImportedMonthlySnapshot({
    balances: { "2026-12-10": 50000, "2026-12-15": 90000 },
  });
  assert.equal(defaultPlan(source, {}, "2026-12").base.cash, 90000);
});

test("one statement replaces only the matching card amount", () => {
  const source = createImportedMonthlySnapshot({ statements: [createStatement()] });
  const { base, notes } = defaultPlan(source, {}, "2026-12");
  assert.equal(base["amount-0"], 355);
  assert.match(notes[0], /2026-12-22/);
  assert.equal(base["amount-5"], 300);
});

test("conflicting statements leave the imported amount in place", () => {
  const source = createImportedMonthlySnapshot({
    statements: [createStatement(), createStatement({ due: "2026-12-23", amount: 399 })],
  });
  assert.equal(defaultPlan(source, {}, "2026-12").base["amount-0"], 1200);
});

test("rollover carries settings, reserve and recurring amounts, leaving missing cards unknown", () => {
  const plans = {
    "2026-12": createMonthlyPlan({
      revision: 1,
      plan: { reserve: 30000, "amount-1": 4200, "midmonth-8": true, "remaining-1": 0 },
    }),
  };
  const source = createImportedMonthlySnapshot();
  const { base } = defaultPlan(source, plans, "2027-01");
  assert.equal(base.reserve, 30000);
  assert.equal(base["remaining-1"], 4200);
  assert.equal(base["midmonth-8"], true);
  assert.equal(base["amount-0"], null);
  assert.equal(totals(base, source, "2027-01").endLeft, null);
  const changes = editField(base, {}, "amount-0", 700);
  assert.equal(changes["remaining-0"], 700);
  const partial = editField(base, changes, "remaining-0", 250);
  assert.equal(editField(base, partial, "amount-0", 800)["remaining-0"], 250);
});

/** Create a local month with savings and a pending card bill. */
function createMarchSnapshot(overrides: Partial<MonthlySnapshot> = {}): MonthlySnapshot {
  const names = ["Rent", "Internet", "Card", "Annual"];
  return createMonthlySnapshot({
    names,
    billDefaults: names.map((_, index) =>
      createBillDefaults({ index, card: index === 2, midmonth: index === 0 }),
    ),
    billMonths: {
      "2027-03": {
        0: createBillMonth(),
        1: createBillMonth({ amount: 8000, remaining: 8000, due: "2027-03-18" }),
        2: createBillMonth({
          amount: null,
          remaining: null,
          due: "2027-03-17",
          awaitingStatement: true,
        }),
      },
    },
    contributions: { "2027-03": [createMonthlyContribution()] },
    ...overrides,
  });
}

test("a pending card due after midmonth only withholds the closing balance", () => {
  const source = createMarchSnapshot();
  const { base } = defaultPlan(source, {}, "2027-03");
  const amounts = totals(base, source, "2027-03");
  assert.equal(base["remaining-2"], null);
  assert.equal(amounts.endLeft, null);
  assert.equal(amounts.midLeft, 100000);
});

test("a matching statement counts local bills and savings once", () => {
  const source = createMarchSnapshot({
    statements: [createStatement({ card: "Card", due: "2027-03-17", amount: 30000 })],
  });
  const { base } = defaultPlan(source, {}, "2027-03");
  assert.equal(totals(base, source, "2027-03").endLeft, 42000);
  assert.equal(totals({ ...base, "remaining-0": 100000 }, source, "2027-03").endLeft, 92000);
});

test("a pending card without a due date also withholds the midmonth balance", () => {
  const source = createMonthlySnapshot({
    names: ["Card"],
    billDefaults: [createBillDefaults({ card: true })],
    billMonths: {
      "2027-03": {
        0: createBillMonth({ amount: null, remaining: null, due: null, awaitingStatement: true }),
      },
    },
  });
  const { base } = defaultPlan(source, {}, "2027-03");
  assert.equal(totals(base, source, "2027-03").midLeft, null);
});
