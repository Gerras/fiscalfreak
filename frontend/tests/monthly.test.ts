import { assert, test } from "vitest";
import { defaultPlan, editField, totals } from "../src/pages/monthlyPlan.ts";

import { snapshot } from "./snapshot";

test("cash, mid-month and history totals use their own bill settings", () => {
  const { base } = defaultPlan(snapshot(), {}, "2026-12");
  const amounts = totals(base, 9, false);
  assert.equal(amounts.due, 800);
  assert.equal(amounts.mid, 0);
  assert.equal(amounts.total, 7400);
  assert.equal(amounts.endLeft, 74200);
  assert.equal(amounts.midLeft, 75000);
  const changes = editField(base, {}, "paid-7", true);
  assert.deepEqual(changes, { "remaining-7": 0 });
  assert.equal(totals({ ...base, ...changes }, 9, false).endLeft, 74500);
  assert.deepEqual(editField(base, changes, "paid-7", false), {});
});

test("confirmed payments, new bank balances and statement fallback", () => {
  const source = snapshot();
  source.balances["2026-12-15"] = 90000;
  source.statements = [{ card: "Card A", due: "2026-12-22", amount: 355 }];
  const prior = defaultPlan(source, {}, "2026-11");
  assert.equal(prior.confirmed, true);
  assert.equal(totals(prior.base, 9, true).due, 0);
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
  assert.equal(totals(base, 9, false).endLeft, null);
  const changes = editField(base, {}, "amount-0", 700);
  assert.equal(changes["remaining-0"], 700);
  const partial = editField(base, changes, "remaining-0", 250);
  assert.equal(editField(base, partial, "amount-0", 800)["remaining-0"], 250);
});
