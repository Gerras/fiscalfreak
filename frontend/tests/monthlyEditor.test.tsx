import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test, vi } from "vitest";
import type { MonthlyData } from "../src/api/generated";
import { Monthly } from "../src/pages/Monthly";
import {
  createBillDefaults,
  createBillMonth,
  createBillSchedule,
  createImportedMonthlySnapshot,
  createMonthlyData,
  createMonthlyPlan,
  createMonthlySnapshot,
  createStatement,
} from "./monthlyFixtures";
import { enter, recordSave, save, undo } from "./planners";
import { renderPage } from "./render";
import { server } from "./server";

/** Anchor the editor to the fixture month without replacing user-event timers. */
async function openMonth(overrides: Partial<MonthlyData> = {}) {
  const data = createMonthlyData(overrides);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 14, 12));
  server.use(http.get("/api/monthly", () => HttpResponse.json(data)));
  const { user } = renderPage("/#monthly", <Monthly />);
  await screen.findByLabelText(data.snapshot?.spendingCash ? "Spending cash" : "Chequing balance");
  return user;
}

test("missing snapshots explain how to start a plan", async () => {
  renderPage("/#monthly", <Monthly />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Monthly plans are unavailable");
});

test("a saved plan without bills appears in history and retains its cash and reserve", async () => {
  await openMonth({ snapshot: createMonthlySnapshot(), plans: { "2027-03": createMonthlyPlan() } });
  expect(screen.getByLabelText("Plan month")).toHaveValue("2027-03");
  expect(screen.getByText("No bills due this month.")).toBeVisible();
  expect(screen.getAllByText("$2,500.00")).toHaveLength(2);
  expect(screen.getByRole("button", { name: /Mar.*2027/ })).toBeVisible();
  expect(screen.getByText("Saved on PC")).toBeVisible();
});

test("after saving a later month, the planner opens on the current month", async () => {
  await openMonth({
    snapshot: createMonthlySnapshot({ firstMonth: "2026-10", initialMonth: "2026-10" }),
    plans: {
      "2026-10": createMonthlyPlan(),
      "2026-11": createMonthlyPlan({ revision: 1, plan: { cash: 50000 } }),
    },
  });
  expect(screen.getByLabelText("Plan month")).toHaveValue("2026-12");
});

test("the completed plan replaces a partial import while the prior month keeps its paid bills", async () => {
  const snapshot = createMonthlySnapshot({
    firstMonth: "2027-02",
    asOf: "2027-02-28",
    cash: 250000,
    paidThrough: "2027-02",
    names: ["Old club", "Rent", "New club"],
    billDefaults: [
      createBillDefaults({ historicalOnly: true, carry: true, excludeFrom: "2027-03" }),
      createBillDefaults({ index: 1, midmonth: true }),
      createBillDefaults({
        index: 2,
        activeFrom: "2027-03",
        schedule: createBillSchedule({
          frequency: "monthly",
          amount: 2500,
          day: "20",
          due: "2027-03-20",
        }),
      }),
    ],
    history: { "2027-02": [3000, 120000, 123000], "2027-03": [null, 100000, 100000] },
    billMonths: {
      "2027-03": {
        1: createBillMonth({ amount: 150000, remaining: 0 }),
        2: createBillMonth({ amount: 2500, remaining: 2500, due: "2027-03-20" }),
      },
    },
  });
  const user = await openMonth({
    snapshot,
    plans: {
      "2027-03": createMonthlyPlan({
        revision: 1,
        plan: { "amount-0": 3000, "remaining-0": 3000, "remaining-2": 1000 },
      }),
    },
  });
  const history = within(screen.getByRole("table", { name: "Monthly history" }));
  const march = history.getByRole("row", { name: /Mar.*2027/ });
  expect(march).toHaveTextContent("$1,525.00");
  expect(march).toHaveTextContent("$25.00");
  expect(screen.queryByLabelText("Old club Full month")).toBeNull();
  expect(screen.getByLabelText("Rent Paid")).toBeChecked();
  expect(screen.getByLabelText("New club Still due")).toHaveValue(10);
  expect(screen.getByText("$2,490.00")).toBeVisible();

  const february = history.getByRole("row", { name: /Feb.*2027/ });
  expect(february).toHaveTextContent("$1,230.00");
  expect(february).toHaveTextContent("Paid");
  await user.click(within(february).getByRole("button"));
  expect(screen.getByLabelText("Old club Full month")).toHaveValue(30);
  expect(screen.getByLabelText("Old club Paid")).toBeChecked();
  expect(screen.queryByLabelText("New club Full month")).toBeNull();
  expect(screen.getByLabelText("Spending cash")).toHaveValue(2500);
});

test("marking a bill paid affects remaining cash without changing the bank balance", async () => {
  const user = await openMonth();
  expect(screen.getByText("$742.00")).toBeVisible();
  await user.click(screen.getByLabelText("Insurance Paid"));
  expect(screen.getByText("$745.00")).toBeVisible();
  expect(screen.getByLabelText("Chequing balance")).toHaveValue(1000);
  expect(screen.getByLabelText("Insurance Still due")).toHaveValue(0);
  await user.click(undo());
  expect(screen.getByLabelText("Insurance Paid")).not.toBeChecked();
  expect(save()).toBeDisabled();
});

test("only changed fields are sent for the selected month", async () => {
  const bodies = recordSave("monthly");
  const user = await openMonth();
  await enter(user, "Chequing balance", "1234.56");
  await user.click(screen.getByLabelText("Insurance Paid"));
  await user.click(save());
  expect(await screen.findByText("Saved on PC")).toBeVisible();
  expect(bodies).toEqual([
    { month: "2026-12", revision: 0, plan: { cash: 123456, "remaining-7": 0 } },
  ]);
  expect(undo()).toBeDisabled();
});

test("a single matching statement replaces its imported value while other cards warn", async () => {
  await openMonth({
    snapshot: createImportedMonthlySnapshot({ statements: [createStatement({ amount: 4025 })] }),
  });
  expect(screen.getByText(/Statement · due 2026-12-22/)).toBeVisible();
  expect(screen.getByText(/Missing or unclear card statements/)).toBeVisible();
  expect(screen.getByLabelText(/Card A Full month/)).toHaveValue(40.25);
});

test("declining a month switch keeps the draft, accepting it shows confirmed payments", async () => {
  const user = await openMonth();
  await enter(user, "Reserve to keep", "275");
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const prior = screen.getByRole("button", { name: /Nov.*2026/ });
  await user.click(prior);
  expect(screen.getByLabelText("Reserve to keep")).toHaveValue(275);
  await user.click(prior);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText("Plan month")).toHaveValue("2026-11");
  expect(screen.getByLabelText("Insurance Paid")).toBeChecked();
  expect(save()).toBeDisabled();
});

test("a failed save leaves the draft available for retry", async () => {
  server.use(http.put("/api/monthly", () => new HttpResponse(null, { status: 503 })));
  const user = await openMonth();
  await enter(user, "Reserve to keep", "210");
  await user.click(save());
  expect(await screen.findByText(/Save failed/)).toBeVisible();
  expect(save()).toBeEnabled();
  recordSave("monthly");
  await user.click(save());
  expect(await screen.findByText("Saved on PC")).toBeVisible();
  expect(screen.getByLabelText("Reserve to keep")).toHaveValue(210);
});
