import assert from "node:assert/strict";
import test from "node:test";
import { dailyAmounts, selectDay, spendingStats } from "../src/pages/spendingMetrics.ts";
import { periodChange } from "../src/utils.ts";

test("daily net amounts include both ends of the reporting cycle, refunds and empty days", () => {
  const days = dailyAmounts(
    { start: "2025-12-18", end: "2026-01-17" },
    { "2025-12-18": 850, "2026-01-17": -1150 },
  );
  assert.equal(days.length, 31);
  assert.deepEqual(days[0], { key: "2025-12-18", total: 850, empty: false });
  assert.deepEqual(days[1], { key: "2025-12-19", total: 0, empty: true });
  assert.deepEqual(days.at(-1), { key: "2026-01-17", total: -1150, empty: false });
  assert.equal(
    days.reduce((sum, day) => sum + day.total, 0),
    -300,
  );
});

test("leap day and offsetting transactions remain visible when net spending is zero", () => {
  const cycle = { start: "2024-02-01", end: "2024-02-29" };
  const days = dailyAmounts(cycle, { [cycle.end]: 0 });
  assert.equal(days.length, 29);
  assert.deepEqual(days.at(-1), { key: cycle.end, total: 0, empty: false });
});

test("selecting a day drops only incompatible category and merchant filters", () => {
  const day = "2026-01-02";
  const filters = { category: "Dining", merchant: "Cafe" };
  const select = (category, merchant, both) =>
    selectDay({ category, merchant, both }, filters, day);
  assert.deepEqual(select(true, true, true), { day, ...filters });
  assert.deepEqual(selectDay(undefined, filters, day), { day, category: "", merchant: "" });
  assert.deepEqual(select(true, false, false), { day, ...filters, merchant: "" });
  assert.deepEqual(select(false, true, false), { day, ...filters, category: "" });
  assert.deepEqual(select(true, true, false), { day, ...filters, merchant: "" });
  assert.deepEqual(selectDay(undefined, filters, ""), { ...filters, day: "" });
});

test("daily average uses elapsed calendar days and comparison starts only after local month end", () => {
  const periods = {
    "2023-12": { total: 2400, complete: false },
    "2024-01": { start: "2024-01-01", end: "2024-01-31", total: 3100, complete: true },
  };
  const days = dailyAmounts(periods["2024-01"], {
    "2024-01-01": 1200,
    "2024-01-04": -200,
    "2024-01-31": 2100,
  });
  const stats = (date, loaded = true) => spendingStats(periods, "2024-01", date, days, loaded);
  assert.equal(stats("2024-01-01", false).average, null);
  assert.equal(stats("2024-01-01").average, 1200);
  assert.equal(stats("2024-01-04").average, 250);
  assert.equal(stats("2024-01-05").average, 200);
  assert.equal(stats("2024-01-31").comparison, null);
  assert.deepEqual(stats("2024-02-01").comparison, {
    previous: "2023-12",
    cents: 700,
    percent: "+29.2%",
    partial: true,
  });
});

test("Spending compares partial months of unequal length by total and skips gaps", () => {
  const periods = {
    "2024-01": { total: 3100, complete: false },
    "2024-02": { start: "2024-02-01", end: "2024-02-29", total: 2900, complete: false },
  };
  const days = dailyAmounts(periods["2024-02"], {});
  const stats = () => spendingStats(periods, "2024-02", "2024-03-01", days, false);
  assert.equal(stats().average, 100);
  assert.deepEqual(stats().comparison, {
    previous: "2024-01",
    cents: -200,
    percent: "-6.5%",
    partial: true,
  });
  delete periods["2024-01"];
  assert.equal(stats().comparison, null);
  assert.equal(stats().open, false);
});

test("category comparisons use the previous calendar key across years and require complete consecutive periods", () => {
  const periods = {
    "2025-12": { complete: true, total: 1000 },
    "2026-01": { complete: true, total: 750 },
    "2026-03": { complete: true, total: 900 },
    "2026-04": { complete: false, total: 800 },
    "2026-05": { complete: true, total: 1000 },
  };
  const change = (month) => periodChange(periods, month, (p) => p.total);
  assert.deepEqual(change("2026-01"), { cents: -250, percent: "-25.0%" });
  assert.equal(change("2026-03"), null);
  assert.equal(change("2026-04"), null);
  assert.equal(change("2026-05"), null);
  periods["2025-12"].total = 0;
  assert.deepEqual(change("2026-01"), { cents: 750, percent: "" });
  periods["2025-12"].total = -250;
  assert.deepEqual(change("2026-01"), { cents: 1000, percent: "" });
});
