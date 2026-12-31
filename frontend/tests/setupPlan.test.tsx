import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import * as PlanDriver from "./planDriver";
import {
  createAccountDraft,
  createBillDraft,
  createBillsSectionDraft,
  createCardDraft,
  createIncomeDraft,
  createIncomeSectionDraft,
  createStatementDraft,
} from "./planFixtures";

/** Create the two different cards that share a statement in these tests. */
function createSharedAccounts() {
  return [createAccountDraft(), createCardDraft(), createCardDraft({ id: "extra", name: "Extra" })];
}

const sections = [
  { page: "income", label: "No income", next: "Bills and obligations", draft: () => ({}) },
  {
    page: "bills",
    label: "No bills",
    next: "Recurring expenses",
    draft: () => ({ income: createIncomeSectionDraft() }),
  },
  {
    page: "services",
    label: "No recurring services",
    next: "Savings and reserve",
    draft: () => ({ income: createIncomeSectionDraft(), bills: createBillsSectionDraft() }),
  },
] as const;

test.each(sections)("$page blocks progress without an answer", async ({ page, draft }) => {
  const { user, saves } = await PlanDriver.open(page, draft());
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByText(/or confirm you have none/)).toHaveFocus();
  expect(saves).toHaveLength(0);
});

test.each(sections)(
  "$label saves an explicit empty section",
  async ({ page, label, next, draft }) => {
    const { user, saves } = await PlanDriver.open(page, draft());
    await user.click(screen.getByRole("checkbox", { name: label }));
    await user.click(PlanDriver.button("Continue"));
    expect(await screen.findByRole("heading", { name: next })).toBeVisible();
    expect(saves.at(-1)?.draft[page]).toEqual({ answer: "none", rows: [] });
  },
);

test("Continue focuses an incomplete take-home amount", async () => {
  const { user, addTwiceMonthlyIncome } = await PlanDriver.open("income");
  await addTwiceMonthlyIncome(createIncomeDraft({ amount: "2500." }));
  await user.click(PlanDriver.button("Continue"));
  expect(screen.getByLabelText(/Take-home pay/)).toHaveFocus();
});

test("two monthly pay days must differ", async () => {
  const { user, addTwiceMonthlyIncome } = await PlanDriver.open("income");
  await addTwiceMonthlyIncome(createIncomeDraft({ day: "15", secondDay: "15" }));
  await user.click(PlanDriver.button("Continue"));
  expect(screen.getByLabelText("Second pay day (1–31)")).toBeInvalid();
});

test("resuming preserves the exact unfinished pay amount", async () => {
  const { addTwiceMonthlyIncome, saveAndResume, saves } = await PlanDriver.open("income");
  await addTwiceMonthlyIncome(createIncomeDraft({ amount: "2500." }));
  await saveAndResume();
  expect(screen.getByLabelText(/Take-home pay/)).toHaveValue("2,500.");
  expect(saves.at(-1)?.draft.income?.rows?.[0].amount).toBe("2500.");
});

test("Continue focuses an impossible biweekly payday", async () => {
  const { user } = await PlanDriver.open("income", {
    income: createIncomeSectionDraft({
      rows: [
        createIncomeDraft({ frequency: "biweekly", day: "", secondDay: "", payday: "2027-02-29" }),
      ],
    }),
  });
  await user.click(PlanDriver.button("Continue"));
  expect(screen.getByLabelText(/One scheduled payday/)).toHaveFocus();
});

test("switching pay schedules clears old dates and preserves the source ID", async () => {
  const pay = createIncomeDraft();
  const { user, saves } = await PlanDriver.open("income", {
    income: createIncomeSectionDraft({ rows: [pay] }),
  });
  const schedule = screen.getByLabelText("Pay schedule");
  await user.selectOptions(schedule, "biweekly");
  await user.type(screen.getByLabelText(/One scheduled payday/), "2027-03-12");
  await user.selectOptions(schedule, "irregular");
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Bills and obligations" })).toBeVisible();
  expect(saves.at(-1)?.draft.income?.rows?.[0]).toMatchObject({
    id: pay.id,
    amount: "2500.00",
    frequency: "irregular",
    day: "",
    secondDay: "",
    payday: "",
  });
});

test("the remaining bill amount cannot exceed the planned amount", async () => {
  const { user, addBill } = await PlanDriver.open("bills", { income: createIncomeSectionDraft() });
  const bill = await addBill(createBillDraft({ amount: "80" }));
  await user.click(bill.getByRole("radio", { name: "Partly paid" }));
  const remaining = bill.getByLabelText(/Still to pay/);
  await user.type(remaining, "81");
  await user.click(PlanDriver.button("Continue"));
  expect(remaining).toHaveFocus();
});

test("a paid bill saves an explicit zero remaining", async () => {
  const { user, saves, addBill } = await PlanDriver.open("bills", {
    income: createIncomeSectionDraft(),
  });
  const bill = await addBill(createBillDraft());
  await user.click(bill.getByRole("radio", { name: "Paid" }));
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Recurring expenses" })).toBeVisible();
  expect(saves.at(-1)?.draft.bills?.rows?.[0].remaining).toBe("0");
});

test("an annual bill due in a later month has no remaining amount this month", async () => {
  const { user, saves, addBill } = await PlanDriver.open("bills", {
    income: createIncomeSectionDraft(),
  });
  const bill = await addBill(
    createBillDraft({ frequency: "annual", due: "2027-07-01", remaining: "" }),
  );
  expect(bill.queryByLabelText(/Still to pay/)).not.toBeInTheDocument();
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Recurring expenses" })).toBeVisible();
  expect(saves.at(-1)?.draft.bills?.rows?.[0]).toMatchObject({ due: "2027-07-01", remaining: "" });
});

test("every card needs a statement link", async () => {
  const { user, addPendingStatement } = await PlanDriver.open("bills", {
    accounts: createSharedAccounts(),
    income: createIncomeSectionDraft(),
  });
  await addPendingStatement("Visa", "bank");
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByText(/Add a statement for each card/)).toHaveFocus();
});

test("a shared statement keeps both card IDs when moved ahead of another bill", async () => {
  const internet = createBillDraft();
  const statement = createStatementDraft();
  const { user, saves } = await PlanDriver.open("bills", {
    accounts: createSharedAccounts(),
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [internet, statement] }),
  });
  const row = within(screen.getByRole("group", { name: "Bill 2" }));
  await user.click(row.getByLabelText("Extra"));
  await user.click(row.getByRole("button", { name: "Move up" }));
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Recurring expenses" })).toBeVisible();
  expect(saves.at(-1)?.draft.bills?.rows).toMatchObject([
    { id: statement.id, cardIds: ["visa", "extra"] },
    { id: internet.id },
  ]);
});

test("marking a statement as pending clears both amounts", async () => {
  const statement = createStatementDraft({
    amount: "300",
    remaining: "100",
    due: "2027-03-20",
    awaitingStatement: false,
  });
  const { user, saves } = await PlanDriver.open("bills", {
    accounts: [createAccountDraft(), createCardDraft()],
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [statement] }),
  });
  await user.click(screen.getByLabelText("Awaiting statement"));
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Recurring expenses" })).toBeVisible();
  expect(saves.at(-1)?.draft.bills?.rows?.[0]).toMatchObject({
    amount: "",
    remaining: "",
    awaitingStatement: true,
  });
});
