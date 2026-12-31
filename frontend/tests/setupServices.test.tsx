import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import * as PlanDriver from "./planDriver";
import {
  createAccountDraft,
  createBillDraft,
  createBillsSectionDraft,
  createCardDraft,
  createIncomeSectionDraft,
  createLinkedServiceDraft,
  createServiceDraft,
  createServicesSectionDraft,
  createStatementDraft,
} from "./planFixtures";

test("choosing an existing Internet bill is valid immediately, before Continue", async () => {
  const internet = createBillDraft({ amount: "70" });
  const { user, addService } = await PlanDriver.open("services", {
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [internet] }),
  });
  const service = await addService("Internet");
  const link = service.getByLabelText("Already entered under Bills?");
  await user.selectOptions(link, internet.id);
  expect(service.getByText(/Using Internet · \$70\.00/)).toBeVisible();
  expect(link).toBeValid();
  expect(service.queryByText("Choose a bill or enter a new expense.")).not.toBeInTheDocument();
});

test("linking a service stores the bill ID and removes its standalone payment", async () => {
  const internet = createBillDraft();
  const { user, saves } = await PlanDriver.open("services", {
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [internet] }),
    services: createServicesSectionDraft({ rows: [createServiceDraft({ name: "Internet" })] }),
  });
  await user.selectOptions(screen.getByLabelText("Already entered under Bills?"), internet.id);
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Savings and reserve" })).toBeVisible();
  expect(saves.at(-1)?.draft.services?.rows?.[0]).toMatchObject({
    billId: internet.id,
    amount: "",
    paymentId: "",
    due: "",
    remaining: "",
  });
});

test("moving a service to a card clears only its cash payment details", async () => {
  const internet = createBillDraft();
  const tv = createServiceDraft();
  const { user, saves, addService, payServiceSeparately } = await PlanDriver.open("services", {
    accounts: [createAccountDraft(), createCardDraft()],
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [internet, createStatementDraft()] }),
    services: createServicesSectionDraft({
      rows: [createLinkedServiceDraft({ billId: internet.id })],
    }),
  });
  const service = await addService(tv.name);
  await payServiceSeparately(service, tv);
  await user.selectOptions(service.getByLabelText("Payment account"), "visa");
  expect(service.queryByLabelText(/Still to pay/)).not.toBeInTheDocument();
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Savings and reserve" })).toBeVisible();
  expect(saves.at(-1)?.draft.services?.rows).toMatchObject([
    { billId: internet.id, paymentId: "" },
    { billId: "", amount: "20", paymentId: "visa", due: "", remaining: "" },
  ]);
});

test("Back saves a newly linked service before returning to bills", async () => {
  const cloud = createBillDraft({ id: "cloud", name: "Cloud" });
  const { user, saves, addService } = await PlanDriver.open("services", {
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [cloud] }),
  });
  const service = await addService("Storage");
  await user.selectOptions(service.getByLabelText("Already entered under Bills?"), cloud.id);
  await user.click(PlanDriver.button("Back"));
  expect(await screen.findByRole("heading", { name: "Bills and obligations" })).toBeVisible();
  expect(saves.at(-1)?.draft.services?.rows).toMatchObject([{ name: "Storage", billId: cloud.id }]);
});

test("removing a linked bill blocks progress until the service is reassigned", async () => {
  const cloud = createBillDraft({ id: "cloud", name: "Cloud" });
  const { user } = await PlanDriver.open("bills", {
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [cloud] }),
    services: createServicesSectionDraft({
      rows: [createLinkedServiceDraft({ billId: cloud.id })],
    }),
  });
  await user.click(PlanDriver.button("Remove"));
  await user.click(screen.getByLabelText("No bills"));
  await user.click(PlanDriver.button("Continue"));
  const link = await screen.findByLabelText("Already entered under Bills?");
  expect(link).toHaveDisplayValue("Bill unavailable");
  await user.click(PlanDriver.button("Continue"));
  expect(link).toHaveFocus();
});

test("an unavailable bill link can be replaced with a separate payment", async () => {
  const { user, saves, payServiceSeparately } = await PlanDriver.open("services", {
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft(),
    services: createServicesSectionDraft({
      rows: [createLinkedServiceDraft({ billId: "deleted" })],
    }),
  });
  const service = within(screen.getByRole("group", { name: "Service 1" }));
  await user.selectOptions(service.getByLabelText("Already entered under Bills?"), "");
  await payServiceSeparately(service, {
    paymentId: "bank",
    frequency: "monthly",
    amount: "10",
    due: "2027-03-12",
    remaining: "5",
  });
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Savings and reserve" })).toBeVisible();
  expect(saves.at(-1)?.draft.services?.rows?.[0]).toMatchObject({
    billId: "",
    paymentId: "bank",
    amount: "10",
    remaining: "5",
    due: "2027-03-12",
  });
});
