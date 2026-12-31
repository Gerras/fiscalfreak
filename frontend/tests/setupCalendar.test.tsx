import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import * as PlanDriver from "./planDriver";
import {
  createBillDraft,
  createBillsSectionDraft,
  createHouseholdDraft,
  createIncomeDraft,
  createIncomeSectionDraft,
} from "./planFixtures";

test("the planning month picker lets you change the year without typing", async () => {
  const { user } = await PlanDriver.open("household");
  await user.click(PlanDriver.button("Open calendar"));
  await user.click(PlanDriver.button("Previous year"));
  await user.click(PlanDriver.button("December 2026"));
  expect(screen.getByLabelText(/First planning month/)).toHaveValue("2026-12");
});

test("weekly pay needs only a weekday and previews all matching dates", async () => {
  const { user, saves } = await PlanDriver.open("income", {
    income: createIncomeSectionDraft({ rows: [createIncomeDraft()] }),
  });
  await user.selectOptions(screen.getByLabelText("Pay schedule"), "weekly");
  await user.selectOptions(screen.getByLabelText(/Which weekday/), "Friday");
  expect(screen.getByText(/Fri 5, Fri 12, Fri 19, Fri 26/)).toBeVisible();
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Bills and obligations" })).toBeVisible();
  expect(saves.at(-1)?.draft.income?.rows?.[0].payday).toBe("2027-03-05");
});

test("a monthly bill only offers dates in the planning month, even for a stale draft", async () => {
  const { user } = await PlanDriver.open("bills", {
    household: createHouseholdDraft({ firstMonth: "2026-12" }),
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [createBillDraft()] }),
  });
  expect(
    screen.getByText(/Dec 1, 2026 through Dec 31, 2026.*First planning month in Household/),
  ).toBeVisible();
  await user.click(PlanDriver.button("Open calendar"));
  expect(PlanDriver.button("Previous month")).toBeDisabled();
  expect(PlanDriver.button("Next month")).toBeDisabled();
  await user.click(PlanDriver.button("December 31, 2026"));
  expect(screen.getByLabelText(/Due date/)).toHaveValue("2026-12-31");
  expect(PlanDriver.button("Open calendar")).toHaveFocus();
});

test("a changed quarterly schedule allows navigation through the last valid day", async () => {
  const { user } = await PlanDriver.open("bills", {
    household: createHouseholdDraft({ firstMonth: "2027-12" }),
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [createBillDraft()] }),
  });
  await user.selectOptions(screen.getByLabelText("Frequency"), "quarterly");
  await user.click(PlanDriver.button("Open calendar"));
  await user.click(PlanDriver.button("Next month"));
  await user.click(PlanDriver.button("Next month"));
  expect(PlanDriver.button("Next month")).toBeDisabled();
  await user.click(PlanDriver.button("February 29, 2028"));
  expect(screen.getByLabelText(/Due date/)).toHaveValue("2028-02-29");
  expect(screen.queryByRole("radio", { name: "Paid" })).not.toBeInTheDocument();
});

test("choosing a biweekly payday shows the matching Fridays in the plan", async () => {
  const { user } = await PlanDriver.open("income", {
    household: createHouseholdDraft({ firstMonth: "2026-12" }),
    income: createIncomeSectionDraft({
      rows: [createIncomeDraft({ frequency: "biweekly", day: "", secondDay: "" })],
    }),
  });
  await user.click(PlanDriver.button("Open calendar"));
  await user.click(PlanDriver.button("December 18, 2026"));
  expect(screen.getByText(/Fri 4, Fri 18/)).toBeVisible();
});

test("a twice-monthly schedule shows the last day of a shorter month", async () => {
  await PlanDriver.open("income", {
    household: createHouseholdDraft({ firstMonth: "2027-02" }),
    income: createIncomeSectionDraft({ rows: [createIncomeDraft()] }),
  });
  expect(screen.getByText(/Mon 15, Sun 28/)).toBeVisible();
});

test("an irregular payday can only be picked in the month being estimated", async () => {
  const { user } = await PlanDriver.open("income", {
    income: createIncomeSectionDraft({
      rows: [createIncomeDraft({ frequency: "irregular", day: "", secondDay: "" })],
    }),
  });
  await user.click(PlanDriver.button("Open calendar"));
  expect(PlanDriver.button("Previous month")).toBeDisabled();
  expect(PlanDriver.button("Next month")).toBeDisabled();
  await user.keyboard("{Escape}");
  expect(screen.getByLabelText(/Expected payday/)).toHaveValue("");
});
