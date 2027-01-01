import { assert, test } from "vitest";
import { defaultPlan } from "../src/pages/monthlyPlan";
import { totals } from "../src/pages/monthlyTotals";
import {
  createBillDefaults,
  createBillMonth,
  createMonthlyPlan,
  createMonthlySnapshot,
  createStatement,
} from "./monthlyFixtures";

test("a statement follows its bill index when the old name now belongs to another bill", () => {
  const source = createMonthlySnapshot({
    names: ["Card A", "Renamed"],
    billDefaults: [
      createBillDefaults({ index: 3, card: true }),
      createBillDefaults({ index: 0, card: true }),
    ],
    statements: [createStatement({ billIndex: 0, due: "2027-03-10", amount: 30000 })],
  });
  const { base } = defaultPlan(source, {}, "2027-03");
  assert.equal(base["amount-3"], null);
  assert.equal(base["amount-0"], 30000);
  assert.equal(base["remaining-0"], 30000);
});

test("a legacy name shared by two bills cannot resolve either balance", () => {
  const source = createMonthlySnapshot({
    names: ["Card A", "Card A"],
    billDefaults: [
      createBillDefaults({ card: true }),
      createBillDefaults({ index: 1, card: true }),
    ],
    statements: [createStatement({ due: "2027-03-17", amount: 30000 })],
  });
  const { base } = defaultPlan(source, {}, "2027-03");
  assert.equal(base["amount-0"], null);
  assert.equal(base["amount-1"], null);
});

test("a statement leaves a saved amount and partial payment intact", () => {
  const source = createMonthlySnapshot({
    names: ["Card A"],
    billDefaults: [createBillDefaults({ card: true })],
    billMonths: { "2027-03": { 0: createBillMonth({ amount: 24000, remaining: 11000 }) } },
    statements: [createStatement({ billIndex: 0, due: "2027-03-17", amount: 30000 })],
  });
  const { base, notes } = defaultPlan(source, {}, "2027-03");
  assert.equal(base["amount-0"], 24000);
  assert.equal(base["remaining-0"], 11000);
  assert.match(notes[0], /PDF balance \$300.00/);
});

test("a non-card bill with the same name does not block a legacy card statement", () => {
  const source = createMonthlySnapshot({
    names: ["Card A", "Card A"],
    billDefaults: [createBillDefaults(), createBillDefaults({ index: 1, card: true })],
    statements: [createStatement({ due: "2027-03-17", amount: 30000 })],
  });
  const { base } = defaultPlan(source, {}, "2027-03");
  assert.equal(base["amount-1"], 30000);
});

test("a later statement uses its due date until the household overrides the payment window", () => {
  const source = createMonthlySnapshot({
    names: ["Card A"],
    billDefaults: [createBillDefaults({ card: true })],
    statements: [createStatement({ billIndex: 0, due: "2027-04-15", amount: 30000 })],
  });
  const { base } = defaultPlan(source, {}, "2027-04");
  assert.equal(totals(base, source, "2027-04").mid, 30000);
  const override = createMonthlyPlan({ plan: { "midmonth-0": false } });
  const fields = { ...base, ...override.plan };
  assert.equal(totals(fields, source, "2027-04").mid, 0);
});

test("a manual amount and paid override take precedence over a statement on an awaiting bill", () => {
  const source = createMonthlySnapshot({
    names: ["Card A"],
    billDefaults: [createBillDefaults({ card: true })],
    billMonths: {
      "2027-03": {
        0: createBillMonth({ amount: null, remaining: null, due: null, awaitingStatement: true }),
      },
    },
    statements: [createStatement({ billIndex: 0, due: "2027-03-17", amount: 30000 })],
  });
  const plan = createMonthlyPlan({ plan: { "amount-0": 25000, "remaining-0": 0 } });
  const { base, notes } = defaultPlan(source, { "2027-03": plan }, "2027-03");
  const fields = { ...base, ...plan.plan };
  assert.equal(fields["amount-0"], 25000);
  assert.equal(totals(fields, source, "2027-03").due, 0);
  assert.match(notes[0], /PDF balance \$300.00/);
});
