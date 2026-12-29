import { assert, test } from "vitest";
import { defaultPlan, editField } from "../src/pages/monthlyPlan.ts";
import { totals } from "../src/pages/monthlyTotals.ts";

import { localPlan, snapshot } from "./snapshot";

test("cash, mid-month and history totals use their own bill settings", () => {
  const source = snapshot();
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

test("confirmed payments, new bank balances and statement fallback", () => {
  const source = snapshot();
  source.balances["2026-12-15"] = 90000;
  source.statements = [{ card: "Card A", due: "2026-12-22", amount: 355 }];
  const prior = defaultPlan(source, {}, "2026-11");
  assert.equal(prior.confirmed, true);
  assert.equal(totals(prior.base, source, "2026-11").due, 0);
  const { base, notes } = defaultPlan(source, {}, "2026-12");
  assert.equal(base.cash, 90000);
  assert.equal(base["amount-0"], 355);
  assert.match(notes[0], /2026-12-22/);
  assert.equal(base["amount-5"], 300);
  source.statements.push({ card: "Card A", due: "2026-12-23", amount: 399 });
  assert.equal(defaultPlan(source, {}, "2026-12").base["amount-0"], 1200);
});

test("rollover carries settings, reserve and recurring amounts, leaving missing cards unknown", () => {
  const plans = {
    "2026-12": {
      revision: 1,
      plan: { reserve: 30000, "amount-1": 4200, "midmonth-8": true, "remaining-1": 0 },
    },
  };
  const { base } = defaultPlan(snapshot(), plans, "2027-01");
  assert.equal(base.reserve, 30000);
  assert.equal(base["remaining-1"], 4200);
  assert.equal(base["midmonth-8"], true);
  assert.equal(base["amount-0"], null);
  assert.equal(totals(base, snapshot(), "2027-01").endLeft, null);
  const changes = editField(base, {}, "amount-0", 700);
  assert.equal(changes["remaining-0"], 700);
  const partial = editField(base, changes, "remaining-0", 250);
  assert.equal(editField(base, partial, "amount-0", 800)["remaining-0"], 250);
});

test("local amounts and savings count once, with cash withheld until the statement arrives", () => {
  const source = localPlan();
  const month = "2027-03";
  source.names = ["Rent", "Internet", "Card", "Annual"];
  source.billDefaults = source.names.map((_, index) => ({
    index,
    card: index === 2,
    spending: true,
    midmonth: index === 0,
    include: true,
    carry: false,
    excludeFrom: null,
  }));
  source.billMonths[month] = {
    0: { amount: 150000, remaining: 150000, due: "2027-03-12", awaitingStatement: false },
    1: { amount: 8000, remaining: 8000, due: "2027-03-18", awaitingStatement: false },
    2: { amount: null, remaining: null, due: "2027-03-17", awaitingStatement: true },
  };
  source.contributions[month] = [
    { id: "transfer", name: "Savings", due: "2027-03-20", spending: true, remaining: 20000 },
  ];
  const { base } = defaultPlan(source, {}, month);
  assert.equal(base["remaining-2"], null);
  assert.equal(totals(base, source, month).endLeft, null);
  assert.equal(totals(base, source, month).midLeft, 100000);
  source.statements.push({ card: "Card", due: "2027-03-17", amount: 30000 });
  const resolved = defaultPlan(source, {}, month).base;
  assert.equal(totals(resolved, source, month).endLeft, 42000);
  assert.equal(totals({ ...resolved, "remaining-0": 100000 }, source, month).endLeft, 92000);
  source.billMonths[month][2].due = null;
  source.statements = [];
  const unknown = defaultPlan(source, {}, month).base;
  assert.equal(totals(unknown, source, month).midLeft, null);
});
