import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { createSavingsSectionDraft } from "./finishFixtures";
import { createAccountDraft } from "./planFixtures";
import * as SettingsDriver from "./settingsDriver";
import { createSettingsPlan } from "./settingsFixtures";

test("each save sends only the edited section and uses the latest revision", async () => {
  const { user, saves, edit } = SettingsDriver.open();
  await edit("Household");
  const month = screen.getByLabelText(/First planning month/);
  expect(month).toHaveValue("2027-03");
  expect(month).toHaveAttribute("readonly");
  const name = screen.getByLabelText("Household name");
  await user.clear(name);
  await user.type(name, "Maple");
  await user.click(SettingsDriver.button("Save changes"));
  expect(await screen.findByText("Household saved.")).toBeVisible();

  await edit("Savings and reserve");
  const reserve = screen.getByLabelText(/Cash reserve/);
  await user.clear(reserve);
  await user.type(reserve, "650.25");
  await user.click(SettingsDriver.button("Save changes"));
  expect(await screen.findByText("Savings and reserve saved.")).toBeVisible();
  expect(saves).toEqual([
    {
      revision: 4,
      edit: {
        section: "household",
        values: { name: "Maple", firstMonth: "2027-03", cycleDay: "" },
      },
    },
    {
      revision: 5,
      edit: { section: "savings", values: createSavingsSectionDraft({ reserve: "650.25" }) },
    },
  ]);
});

test("cancel discards an unsaved name when reopening Household", async () => {
  const { user, saves, edit } = SettingsDriver.open();
  await edit("Household");
  await user.clear(screen.getByLabelText("Household name"));
  await user.click(SettingsDriver.button("Cancel"));
  await edit("Household");
  expect(screen.getByLabelText("Household name")).toHaveValue("Cedar");
  expect(saves).toHaveLength(0);
});

test("an empty household name blocks saving", async () => {
  const { user, saves, edit } = SettingsDriver.open();
  await edit("Household");
  const name = screen.getByLabelText("Household name");
  await user.clear(name);
  await user.click(SettingsDriver.button("Save changes"));
  expect(name).toBeInvalid();
  expect(saves).toHaveLength(0);
});

test("a revision conflict keeps the edited name available", async () => {
  const { user, saves, edit } = SettingsDriver.open(createSettingsPlan(), 5);
  await edit("Household");
  const name = screen.getByLabelText("Household name");
  await user.clear(name);
  await user.type(name, "Maple");
  await user.click(SettingsDriver.button("Save changes"));
  expect(await screen.findByText(/updated in another tab/)).toBeVisible();
  expect(screen.getByLabelText("Household name")).toHaveValue("Maple");
  expect(saves).toHaveLength(1);
});

test("a read-only plan shows the reason and disables all edits", async () => {
  const readOnlyReason = "This household lacks a complete editable plan.";
  SettingsDriver.open(createSettingsPlan({ readOnlyReason }));
  expect(await screen.findByText(readOnlyReason)).toBeVisible();
  for (const button of screen.getAllByRole("button", { name: /^Edit / })) {
    expect(button).toBeDisabled();
  }
});

test("archiving an unlinked account keeps the linked account with the same last four digits", async () => {
  const linked = createAccountDraft({ lastFour: "1234" });
  const spare = createAccountDraft({ id: "joint", name: "Joint", lastFour: "1234" });
  const { plan } = createSettingsPlan();
  const { user, saves, edit } = SettingsDriver.open(
    createSettingsPlan({ plan: { ...plan, accounts: [linked, spare] } }),
  );
  await edit("Accounts");
  const first = within(screen.getByRole("group", { name: "Account 1" }));
  const second = within(screen.getByRole("group", { name: "Account 2" }));
  expect(first.getByLabelText("Account type")).toBeDisabled();
  expect(first.getByRole("button", { name: "Archive" })).toBeDisabled();
  await user.click(second.getByRole("button", { name: "Archive" }));
  await user.click(SettingsDriver.button("Save changes"));
  expect(await screen.findByText("Accounts saved.")).toBeVisible();
  expect(saves).toEqual([{ revision: 4, edit: { section: "accounts", values: [linked] } }]);
});

test("a saved direct debit keeps its payment history by blocking removal and bill linking", async () => {
  const { edit } = SettingsDriver.open();
  await edit("Recurring expenses");
  const service = within(screen.getByRole("group", { name: "Service 1" }));
  expect(service.getByLabelText("Payment account")).toHaveValue("bank");
  expect(service.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  expect(service.queryByLabelText("Already entered under Bills?")).not.toBeInTheDocument();
});

test.each([
  ["Income", "Source", "Pay"],
  ["Bills and obligations", "Bill name", "Internet"],
  ["Recurring expenses", "Service name", "TV"],
])("opening %s loads its saved row", async (title, label, value) => {
  const { edit } = SettingsDriver.open();
  await edit(title);
  expect(screen.getByLabelText(label)).toHaveValue(value);
});
