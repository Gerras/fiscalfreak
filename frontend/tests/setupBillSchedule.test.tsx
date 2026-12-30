import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import type { BillDraft } from "../src/api/generated";
import * as PlanDriver from "./planDriver";
import { createBillDraft, createBillsSectionDraft, createIncomeSectionDraft } from "./planFixtures";

/** Start with a single mortgage so each test can exercise one scheduling choice. */
function openMortgage(overrides: Partial<BillDraft> = {}) {
  const mortgage = createBillDraft({ name: "Mortgage", amount: "1000", ...overrides });
  return PlanDriver.open("bills", {
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [mortgage] }),
  });
}

test("weekly bills ask for a weekday and save one price plus all five payments", async () => {
  const { user, saves } = await openMortgage();
  await user.selectOptions(screen.getByLabelText("Frequency"), "Weekly");
  await user.selectOptions(screen.getByLabelText("Which weekday is it due?"), "Monday");
  expect(screen.getByText(/Mon 1, Mon 8, Mon 15, Mon 22, Mon 29/)).toBeVisible();
  expect(screen.getByText("5 payments · $5,000.00 total")).toBeVisible();
  await user.click(screen.getByRole("radio", { name: "Unpaid" }));
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Recurring expenses" })).toBeVisible();
  expect(saves.at(-1)?.draft.bills?.rows?.[0]).toMatchObject({
    frequency: "weekly",
    amount: "1000",
    remaining: "5000.00",
    due: "2027-03-01",
  });
});

test("the calendar anchor picks the right alternating weeks and allows a partial month", async () => {
  const { user, saveAndResume } = await openMortgage();
  await user.selectOptions(screen.getByLabelText("Frequency"), "Every two weeks");
  await user.click(PlanDriver.button("Open calendar"));
  await user.click(PlanDriver.button("March 15, 2027"));
  expect(screen.getByText(/Mon 1, Mon 15, Mon 29/)).toBeVisible();
  await user.click(screen.getByRole("radio", { name: "Partly paid" }));
  await user.type(screen.getByLabelText(/Still to pay this month/), "2000");
  await saveAndResume();
  expect(screen.getByLabelText(/Still to pay this month/)).toHaveValue("2,000.00");
  expect(screen.getByText("3 payments · $3,000.00 total")).toBeVisible();
});

test("twice monthly requires distinct days and includes the last day of the month", async () => {
  const { user } = await openMortgage();
  await user.selectOptions(screen.getByLabelText("Frequency"), "Twice monthly");
  await user.selectOptions(screen.getByLabelText("First payment day"), "15");
  const second = screen.getByLabelText("Second payment day");
  await user.selectOptions(second, "15");
  expect(second).toBeInvalid();
  await user.selectOptions(second, "Last day of the month");
  expect(screen.getByText(/Mon 15, Wed 31/)).toBeVisible();
  expect(screen.getByText("2 payments · $2,000.00 total")).toBeVisible();
});

test("changing frequencies clears obsolete dates and payment status", async () => {
  const { user, saves } = await openMortgage({
    frequency: "twice-monthly",
    day: "1",
    secondDay: "15",
    due: "",
    remaining: "2000",
  });
  await user.selectOptions(screen.getByLabelText("Frequency"), "monthly");
  expect(screen.getByLabelText(/Due date/)).toHaveValue("");
  expect(screen.getByRole("radio", { name: "Unpaid" })).not.toBeChecked();
  await user.click(PlanDriver.button("Save and exit"));
  await screen.findByRole("button", { name: "Resume setup" });
  expect(saves.at(-1)?.draft.bills?.rows?.[0]).toMatchObject({
    day: "",
    secondDay: "",
    due: "",
    remaining: "",
  });
});
