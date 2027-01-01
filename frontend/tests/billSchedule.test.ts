import { expect, test } from "vitest";
import { defaultPlan } from "../src/pages/monthlyPlan";
import { totals } from "../src/pages/monthlyTotals";
import {
  createBillDefaults,
  createBillMonth,
  createBillSchedule,
  createMonthlySnapshot,
} from "./monthlyFixtures";

test("a three-payment month only reserves the unpaid portion due by the 15th", () => {
  const source = createMonthlySnapshot({
    names: ["Mortgage"],
    billDefaults: [createBillDefaults({ midmonth: true, schedule: createBillSchedule() })],
    billMonths: {
      "2027-03": { 0: createBillMonth({ amount: 300000, remaining: 155025, due: "2027-03-01" }) },
    },
  });
  const { base, notes } = defaultPlan(source, {}, "2027-03");
  expect(notes[0]).toContain("Mon 1, Mon 15, Mon 29");
  expect(totals(base, source, "2027-03")).toMatchObject({ total: 300000, due: 155025, mid: 55025 });
});

test("later months count the actual fortnightly dates without carrying the previous total", () => {
  const source = createMonthlySnapshot({
    names: ["Mortgage"],
    billDefaults: [createBillDefaults({ midmonth: true, schedule: createBillSchedule() })],
  });
  const { base, notes } = defaultPlan(source, {}, "2027-04");
  expect(notes[0]).toContain("Mon 12, Mon 26");
  expect(totals(base, source, "2027-04")).toMatchObject({
    total: 200000,
    due: 200000,
    mid: 100000,
  });
  expect(defaultPlan(source, {}, "2027-02").base).not.toHaveProperty("amount-0");
});

test("twice-monthly bills keep both payments when both days fall on leap day", () => {
  const schedule = createBillSchedule({
    frequency: "twice-monthly",
    day: "30",
    secondDay: "31",
    due: "",
  });
  const source = createMonthlySnapshot({
    names: ["Loan"],
    billDefaults: [createBillDefaults({ midmonth: true, schedule })],
  });
  const { base, notes } = defaultPlan(source, {}, "2028-02");
  expect(notes[0]).toContain("Tue 29, Tue 29");
  expect(totals(base, source, "2028-02")).toMatchObject({ total: 200000, due: 200000, mid: 0 });
});

test("a monthly debit renews at the full amount after a paid first month", () => {
  const schedule = createBillSchedule({
    frequency: "monthly",
    amount: 3700,
    day: "31",
    due: "2027-03-31",
  });
  const source = createMonthlySnapshot({
    names: ["Club"],
    billDefaults: [createBillDefaults({ schedule, activeFrom: "2027-03" })],
    billMonths: {
      "2027-03": { 0: createBillMonth({ amount: 3700, remaining: 0, due: "2027-03-31" }) },
    },
  });
  const { base, notes } = defaultPlan(source, {}, "2027-04");
  expect(notes[0]).toContain("Fri 30");
  expect(totals(base, source, "2027-04")).toMatchObject({ total: 3700, due: 3700, mid: 0 });
  expect(totals({ ...base, "midmonth-0": true }, source, "2027-04").mid).toBe(3700);
});

test("a twice-monthly legacy bill subtracts only the outstanding first instalment by the 15th", () => {
  const schedule = createBillSchedule({
    frequency: "twice-monthly",
    day: "10",
    secondDay: "20",
    due: "",
  });
  const source = createMonthlySnapshot({
    names: ["Loan"],
    billDefaults: [createBillDefaults({ schedule, midmonth: true })],
    history: { "2027-03": [250000, 250000] },
    billMonths: {
      "2027-03": { 0: createBillMonth({ amount: 200000, remaining: 155000, due: "2027-03-10" }) },
    },
  });
  const { base } = defaultPlan(source, {}, "2027-03");
  expect(totals(base, source, "2027-03")).toMatchObject({ total: 200000, due: 155000, mid: 55000 });
});
