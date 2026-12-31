import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import * as FinishDriver from "./finishDriver";
import { createContributionDraft, createSavingsSectionDraft } from "./finishFixtures";
import * as PlanDriver from "./planDriver";
import {
  createAccountDraft,
  createHouseholdDraft,
  createIncomeDraft,
  createIncomeSectionDraft,
} from "./planFixtures";

test("calendar months hide the cycle day until Custom is selected", async () => {
  const { user, saves } = await PlanDriver.open("household");
  const grouping = screen.getByRole("combobox", { name: /How should we group spending/ });
  expect(grouping).toHaveDisplayValue("Calendar months");
  expect(screen.queryByLabelText(/Cycle end day/)).not.toBeInTheDocument();
  await user.selectOptions(grouping, "Custom");
  await user.click(PlanDriver.button("Continue"));
  expect(screen.getByLabelText(/Cycle end day/)).toHaveFocus();
  expect(saves).toHaveLength(0);
});

test("switching a saved custom cycle to calendar months removes the day", async () => {
  const { user, saves } = await PlanDriver.open("household", {
    household: createHouseholdDraft({ cycleDay: "17" }),
  });
  expect(screen.getByLabelText(/Cycle end day/)).toHaveValue("17");
  await user.selectOptions(screen.getByRole("combobox"), "Calendar months");
  expect(screen.queryByLabelText(/Cycle end day/)).not.toBeInTheDocument();
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("button", { name: "Add account" })).toBeVisible();
  expect(saves.at(-1)?.draft.household.cycleDay).toBe("");
});

test("switching away from an invalid custom day clears its error", async () => {
  const { user } = await PlanDriver.open("household");
  const grouping = screen.getByRole("combobox");
  await user.selectOptions(grouping, "Custom");
  const day = screen.getByLabelText(/Cycle end day/);
  await user.type(day, "a3x1");
  expect(day).toHaveValue("31");
  expect(day).toBeInvalid();
  await user.selectOptions(grouping, "Calendar months");
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("button", { name: "Add account" })).toBeVisible();
});

test("an import format requires four digits before continuing", async () => {
  const { user, saves } = await PlanDriver.open("accounts", { accounts: [createAccountDraft()] });
  const format = screen.getByRole("combobox", { name: "Import format" });
  expect(format).toHaveDisplayValue("None");
  await user.selectOptions(format, "Scotiabank Chequing");
  await user.click(PlanDriver.button("Continue"));
  const ending = screen.getByLabelText("Last four digits");
  expect(ending).toHaveFocus();
  expect(saves).toHaveLength(0);
  await user.type(ending, "0012");
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Income" })).toBeVisible();
  expect(saves.at(-1)?.draft.accounts[0]).toMatchObject({
    id: "bank",
    provider: "scotia-bank",
    lastFour: "0012",
  });
});

test("accounts sharing last four digits retain separate IDs and balances", async () => {
  const accounts = [
    createAccountDraft({ lastFour: "1234" }),
    createAccountDraft({ id: "other", name: "Joint", lastFour: "1234", balance: "44" }),
  ];
  const { user, saves } = await PlanDriver.open("accounts", { accounts });
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Income" })).toBeVisible();
  expect(saves.at(-1)?.draft.accounts).toEqual(accounts);
});

test("take-home pay groups dollars and pads cents without changing the saved amount", async () => {
  const { user, saves } = await PlanDriver.open("income", {
    income: createIncomeSectionDraft({ rows: [createIncomeDraft({ amount: "" })] }),
  });
  const pay = screen.getByLabelText(/Take-home pay/);
  await user.type(pay, "a12345.6");
  expect(pay).toHaveValue("12,345.6");
  await user.tab();
  expect(pay).toHaveValue("12,345.60");
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Bills and obligations" })).toBeVisible();
  expect(saves.at(-1)?.draft.income?.rows?.[0].amount).toBe("12345.6");
});

test("savings transfers and the cash reserve show the same CAD format", async () => {
  await FinishDriver.openSavings({
    savings: createSavingsSectionDraft({
      rows: [createContributionDraft({ destinationId: "", amount: "1250", remaining: "1000.5" })],
      reserve: "0",
    }),
  });
  expect(screen.getByLabelText(/Total to save/)).toHaveValue("1,250.00");
  expect(screen.getByLabelText(/Still to transfer/)).toHaveValue("1,000.50");
  expect(screen.getByLabelText(/Cash reserve/)).toHaveValue("0.00");
});
