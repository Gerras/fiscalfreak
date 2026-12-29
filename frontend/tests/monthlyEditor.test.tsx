import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test, vi } from "vitest";
import type { MonthlyData } from "../src/api/generated";
import { Monthly } from "../src/pages/Monthly";
import { enter, recordSave, save, undo } from "./planners";
import { renderPage } from "./render";
import { server } from "./server";
import { localPlan, snapshot } from "./snapshot";

/** Anchor the editor to the fixture month without replacing user-event timers. */
async function openMonth(data: MonthlyData = { snapshot: snapshot(), plans: {} }) {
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
  await openMonth({ snapshot: localPlan(), plans: { "2027-03": { revision: 0, plan: {} } } });
  expect(screen.getByLabelText("Plan month")).toHaveValue("2027-03");
  expect(screen.getByText("No bills due this month.")).toBeVisible();
  expect(screen.getAllByText("$2,500.00")).toHaveLength(2);
  expect(screen.getByRole("button", { name: /Mar.*2027/ })).toBeVisible();
  expect(screen.getByText("Saved on PC")).toBeVisible();
});

test("after saving a later month, the planner opens on the current month", async () => {
  const source = localPlan();
  source.firstMonth = "2026-10";
  source.initialMonth = "2026-10";
  await openMonth({
    snapshot: source,
    plans: {
      "2026-10": { revision: 0, plan: {} },
      "2026-11": { revision: 1, plan: { cash: 50000 } },
    },
  });
  expect(screen.getByLabelText("Plan month")).toHaveValue("2026-12");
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
  const source = snapshot();
  source.statements.push({ card: "Card A", due: "2026-12-22", amount: 4025 });
  await openMonth({ snapshot: source, plans: {} });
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
