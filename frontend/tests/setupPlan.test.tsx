import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { bank, button, openPlan, visa } from "./planEditor";

test("an unanswered section blocks progress until none is explicit", async () => {
  const { user, saves } = await openPlan();
  for (const label of ["No income", "No bills", "No recurring services"]) {
    const none = await screen.findByRole("checkbox", { name: label });
    const count = saves.length;
    await user.click(button("Continue"));
    expect(await screen.findByText(/or confirm you have none/)).toHaveFocus();
    expect(saves).toHaveLength(count);
    await user.click(none);
    await user.click(button("Continue"));
  }
  expect(await screen.findByRole("heading", { name: "Savings and reserve" })).toBeVisible();
  expect(saves.at(-1)?.draft).toMatchObject({
    income: { answer: "none", rows: [] },
    bills: { answer: "none", rows: [] },
    services: { answer: "none", rows: [] },
  });
});

test("resume a partial pay amount and clear schedule details on a change", async () => {
  const { user, saves } = await openPlan([bank, visa]);
  await user.click(button("Add income source"));
  await user.type(screen.getByLabelText("Source"), "Pay");
  await user.selectOptions(screen.getByLabelText("Deposit account"), "bank");
  await user.selectOptions(screen.getByLabelText("Pay schedule"), "twice-monthly");
  await user.type(screen.getByLabelText("Pay day (1–31)"), "15");
  await user.type(screen.getByLabelText("Second pay day (1–31)"), "15");
  await user.type(screen.getByLabelText(/Take-home pay/), "2500.");
  await user.click(button("Continue"));
  expect(screen.getByLabelText(/Take-home pay/)).toHaveFocus();
  expect(screen.getByLabelText("Second pay day (1–31)")).toBeInvalid();
  await user.click(button("Save and exit"));
  await user.click(await screen.findByRole("link", { name: "Resume setup" }));
  const amount = await screen.findByLabelText(/Take-home pay/);
  expect(amount).toHaveValue("2500.");
  await user.type(amount, "00");
  await user.selectOptions(screen.getByLabelText("Pay schedule"), "biweekly");
  await user.type(screen.getByLabelText(/Known payday/), "2027-02-29");
  await user.click(button("Continue"));
  expect(screen.getByLabelText(/Known payday/)).toHaveFocus();
  await user.selectOptions(screen.getByLabelText("Pay schedule"), "irregular");
  await user.click(button("Continue"));
  expect(await screen.findByRole("heading", { name: "Bills and obligations" })).toBeVisible();
  expect(saves[1].draft.income?.rows?.[0]).toMatchObject({
    id: saves[0].draft.income?.rows?.[0].id,
    day: "",
    secondDay: "",
    payday: "",
    amount: "2500.00",
    frequency: "irregular",
  });
});

test("share a statement, link a bill by ID and keep a card service separate", async () => {
  const { user, saves } = await openPlan([bank, visa, { ...visa, id: "extra", name: "Extra" }]);
  await user.click(screen.getByLabelText("No income"));
  await user.click(button("Continue"));
  await user.click(await screen.findByRole("button", { name: "Add bill" }));
  await user.type(screen.getByLabelText("Bill name"), "Internet");
  await user.selectOptions(screen.getByLabelText("Funding account"), "bank");
  await user.selectOptions(screen.getByLabelText("Frequency"), "monthly");
  await user.type(screen.getByLabelText(/Due date/), "2027-03-18");
  await user.type(screen.getByLabelText(/Amount \(CAD/), "80");
  const remaining = screen.getByLabelText(/Remaining/);
  await user.type(remaining, "81");
  await user.click(button("Continue"));
  expect(remaining).toHaveFocus();
  await user.clear(remaining);
  await user.type(remaining, "0");
  await user.click(button("Add statement for Visa"));
  const statement = within(screen.getByRole("group", { name: "Bill 2" }));
  await user.selectOptions(statement.getByLabelText("Funding account"), "bank");
  await user.type(statement.getByLabelText(/Amount \(CAD/), "300");
  await user.click(statement.getByLabelText("Awaiting statement"));
  await user.click(button("Continue"));
  expect(await screen.findByText(/Add a statement for each card/)).toHaveFocus();
  await user.click(statement.getByLabelText("Extra"));
  await user.click(statement.getByRole("button", { name: "Move up" }));
  await user.click(button("Continue"));
  await user.click(await screen.findByRole("button", { name: "Add service" }));
  await user.type(screen.getByLabelText("Service name"), "Internet");
  await user.selectOptions(
    screen.getByLabelText("Link to bill"),
    saves[1].draft.bills?.rows?.[1].id ?? "",
  );
  await user.click(button("Add service"));
  const service = within(screen.getByRole("group", { name: "Service 2" }));
  await user.type(service.getByLabelText("Service name"), "TV");
  await user.selectOptions(service.getByLabelText("Payment account"), "bank");
  await user.selectOptions(service.getByLabelText("Frequency"), "monthly");
  await user.type(service.getByLabelText(/Amount \(CAD/), "20");
  await user.type(service.getByLabelText(/Due date/), "2027-03-15");
  await user.type(service.getByLabelText(/Remaining/), "20");
  await user.selectOptions(service.getByLabelText("Payment account"), "visa");
  expect(service.queryByLabelText(/Remaining/)).not.toBeInTheDocument();
  await user.click(button("Continue"));
  expect(await screen.findByRole("heading", { name: "Savings and reserve" })).toBeVisible();
  expect(saves[2].draft.bills?.rows?.[0]).toMatchObject({
    cardIds: ["visa", "extra"],
    amount: "",
    remaining: "",
    awaitingStatement: true,
  });
  expect(saves[2].draft.services?.rows).toMatchObject([
    { billId: saves[1].draft.bills?.rows?.[1].id, amount: "", paymentId: "" },
    { billId: "", amount: "20", paymentId: "visa", due: "", remaining: "" },
  ]);
});

test("a removed bill must be replaced before a service can continue", async () => {
  const { user, saves } = await openPlan();
  await user.click(screen.getByLabelText("No income"));
  await user.click(button("Continue"));
  await user.click(await screen.findByRole("button", { name: "Add bill" }));
  await user.type(screen.getByLabelText("Bill name"), "Cloud");
  await user.selectOptions(screen.getByLabelText("Funding account"), "bank");
  await user.selectOptions(screen.getByLabelText("Frequency"), "annual");
  await user.type(screen.getByLabelText(/Amount \(CAD/), "120");
  await user.type(screen.getByLabelText(/Due date/), "2027-07-01");
  expect(screen.queryByLabelText(/Remaining/)).not.toBeInTheDocument();
  await user.click(button("Continue"));
  await user.click(await screen.findByRole("button", { name: "Add service" }));
  await user.type(screen.getByLabelText("Service name"), "Storage");
  await user.selectOptions(
    screen.getByLabelText("Link to bill"),
    saves[1].draft.bills?.rows?.[0].id ?? "",
  );
  await user.click(button("Back"));
  await user.click(await screen.findByRole("button", { name: "Remove" }));
  await user.click(screen.getByLabelText("No bills"));
  await user.click(button("Continue"));
  const link = await screen.findByLabelText("Link to bill");
  expect(link).toHaveDisplayValue("Bill unavailable");
  await user.click(button("Continue"));
  expect(link).toHaveFocus();
  await user.selectOptions(link, "");
  await user.selectOptions(screen.getByLabelText("Payment account"), "bank");
  await user.selectOptions(screen.getByLabelText("Frequency"), "monthly");
  await user.type(screen.getByLabelText(/Amount \(CAD/), "10");
  await user.type(screen.getByLabelText(/Due date/), "2027-03-12");
  await user.type(screen.getByLabelText(/Remaining/), "5");
  await user.click(button("Continue"));
  expect(await screen.findByRole("heading", { name: "Savings and reserve" })).toBeVisible();
  expect(saves.at(-1)?.draft.services?.rows?.[0]).toMatchObject({
    billId: "",
    paymentId: "bank",
    amount: "10",
    remaining: "5",
    due: "2027-03-12",
  });
});
