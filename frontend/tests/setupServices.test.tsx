import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import * as PlanDriver from "./planDriver";
import { bank, cloud, internet, none, statement, storage, tv, visa } from "./planFixtures";

test("linking a service stores the bill ID and removes its standalone payment", async () => {
  const { user, saves } = await PlanDriver.open("services", {
    income: none,
    bills: { answer: "listed", rows: [internet] },
    services: { answer: "listed", rows: [{ ...tv, name: "Internet" }] },
  });
  await user.selectOptions(screen.getByLabelText("Link to bill"), internet.id);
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
  const { user, saves, addService, payServiceSeparately } = await PlanDriver.open("services", {
    accounts: [bank, visa],
    income: none,
    bills: { answer: "listed", rows: [internet, statement] },
    services: { answer: "listed", rows: [{ ...storage, billId: internet.id }] },
  });
  const service = await addService(tv.name);
  await payServiceSeparately(service, tv);
  await user.selectOptions(service.getByLabelText("Payment account"), "visa");
  expect(service.queryByLabelText(/Remaining/)).not.toBeInTheDocument();
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Savings and reserve" })).toBeVisible();
  expect(saves.at(-1)?.draft.services?.rows).toMatchObject([
    { billId: internet.id, paymentId: "" },
    { billId: "", amount: "20", paymentId: "visa", due: "", remaining: "" },
  ]);
});

test("Back saves a newly linked service before returning to bills", async () => {
  const { user, saves, addService } = await PlanDriver.open("services", {
    income: none,
    bills: { answer: "listed", rows: [cloud] },
  });
  const service = await addService("Storage");
  await user.selectOptions(service.getByLabelText("Link to bill"), cloud.id);
  await user.click(PlanDriver.button("Back"));
  expect(await screen.findByRole("heading", { name: "Bills and obligations" })).toBeVisible();
  expect(saves.at(-1)?.draft.services?.rows).toMatchObject([{ name: "Storage", billId: cloud.id }]);
});

test("removing a linked bill blocks progress until the service is reassigned", async () => {
  const { user } = await PlanDriver.open("bills", {
    income: none,
    bills: { answer: "listed", rows: [cloud] },
    services: { answer: "listed", rows: [storage] },
  });
  await user.click(PlanDriver.button("Remove"));
  await user.click(screen.getByLabelText("No bills"));
  await user.click(PlanDriver.button("Continue"));
  const link = await screen.findByLabelText("Link to bill");
  expect(link).toHaveDisplayValue("Bill unavailable");
  await user.click(PlanDriver.button("Continue"));
  expect(link).toHaveFocus();
});

test("an unavailable bill link can be replaced with a separate payment", async () => {
  const { user, saves, payServiceSeparately } = await PlanDriver.open("services", {
    income: none,
    bills: none,
    services: { answer: "listed", rows: [storage] },
  });
  const service = within(screen.getByRole("group", { name: "Service 1" }));
  await user.selectOptions(service.getByLabelText("Link to bill"), "");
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
