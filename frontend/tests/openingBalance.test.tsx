import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import * as PlanDriver from "./planDriver";
import { createAccountDraft } from "./planFixtures";

/** Start with a blank spending balance at the account step. */
async function openBalance() {
  const driver = await PlanDriver.open("accounts", {
    accounts: [createAccountDraft({ balance: "" })],
  });
  return { ...driver, input: screen.getByLabelText(/Opening balance/) };
}

test("whole dollars are grouped while typing and show cents on blur", async () => {
  const { user, input, saves, saveAndResume } = await openBalance();
  await user.type(input, "12345");
  expect(input).toHaveValue("12,345");
  await user.tab();
  expect(input).toHaveValue("12,345.00");
  await saveAndResume();
  expect(saves.at(-1)?.draft.accounts[0].balance).toBe("12345");
  expect(screen.getByLabelText(/Opening balance/)).toHaveValue("12,345.00");
});

test("letters, currency symbols and excess decimal places cannot enter the balance", async () => {
  const { user, input } = await openBalance();
  await user.type(input, "-a$2q5.1.23");
  expect(input).toHaveValue("25.12");
});

test("a malformed paste leaves the existing balance untouched", async () => {
  const { user, input } = await openBalance();
  await user.type(input, "9.5");
  await user.paste("invalid1");
  await user.tab();
  expect(input).toHaveValue("9.50");
});

test("an empty balance stays blank and an explicit zero shows both decimal places", async () => {
  const { user, input } = await openBalance();
  await user.click(input);
  await user.tab();
  expect(input).toHaveValue("");
  await user.type(input, "0");
  await user.tab();
  expect(input).toHaveValue("0.00");
});

test("an overdraft uses a separate sign and keeps the correct amount on resume", async () => {
  const { user, input, saves, saveAndResume } = await openBalance();
  await user.type(input, "100.75");
  await user.click(screen.getByLabelText("Overdrawn"));
  await saveAndResume();
  expect(saves.at(-1)?.draft.accounts[0].balance).toBe("-100.75");
  expect(screen.getByLabelText("Overdrawn")).toBeChecked();
});
