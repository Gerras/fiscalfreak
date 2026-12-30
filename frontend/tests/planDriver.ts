import { screen, within } from "@testing-library/react";
import type {
  BillDraft,
  IncomeDraft,
  OnboardingDraft,
  OnboardingState,
  ServiceDraft,
} from "../src/api/generated";
import { installDraft } from "./planFixtures";
import { renderPage } from "./render";

/** Locate a wizard action by its visible label. */
export function button(name: string) {
  return screen.getByRole("button", { name });
}

/** Scope fields to the row just appended by the wizard. */
export function addedRow(name: RegExp) {
  const rows = screen.getAllByRole("group", { name });
  return within(rows[rows.length - 1]);
}

/** Start on a saved page and record each draft submitted to the server. */
export async function open(page: OnboardingState["page"], draft: Partial<OnboardingDraft> = {}) {
  const saves = installDraft(page, draft);
  const { user } = renderPage("/#setup");
  await screen.findByRole("button", { name: "Save and exit" });

  /** Reopen the saved draft from welcome. */
  async function saveAndResume() {
    await user.click(button("Save and exit"));
    await user.click(await screen.findByRole("button", { name: "Resume setup" }));
    await screen.findByRole("button", { name: "Save and exit" });
  }

  /** Enter a new source with two monthly pay days, including unfinished input. */
  async function addTwiceMonthlyIncome({
    name,
    accountId,
    amount,
    day,
    secondDay,
  }: Pick<IncomeDraft, "name" | "accountId" | "amount" | "day" | "secondDay">) {
    await user.click(button("Add income source"));
    const source = addedRow(/^Income source \d+$/);
    await user.type(source.getByLabelText("Source"), name);
    await user.selectOptions(source.getByLabelText("Deposit account"), accountId);
    await user.selectOptions(source.getByLabelText("Pay schedule"), "twice-monthly");
    await user.selectOptions(source.getByLabelText("Pay day (1–31)"), day);
    await user.selectOptions(source.getByLabelText("Second pay day (1–31)"), secondDay);
    await user.type(source.getByLabelText(/Take-home pay/), amount);
  }

  /** Enter a bill through its due date so the test can inspect the remaining amount. */
  async function addBill({
    name,
    fundingId,
    frequency,
    amount,
    due,
  }: Pick<BillDraft, "name" | "fundingId" | "frequency" | "amount" | "due">) {
    await user.click(button("Add bill"));
    const bill = addedRow(/^Bill \d+$/);
    await user.type(bill.getByLabelText("Bill name"), name);
    await user.selectOptions(bill.getByLabelText("Funding account"), fundingId);
    await user.selectOptions(bill.getByLabelText("Frequency"), frequency);
    await user.type(bill.getByLabelText(/Full amount \(CAD/), amount);
    await user.type(bill.getByLabelText(/Due date/), due);
    return bill;
  }

  /** Add a statement whose amount is still unknown. */
  async function addPendingStatement(card: string, fundingId: string) {
    await user.click(button(`Add statement for ${card}`));
    const row = addedRow(/^Bill \d+$/);
    await user.selectOptions(row.getByLabelText("Funding account"), fundingId);
    await user.click(row.getByLabelText("Awaiting statement"));
  }

  /** Create a service and scope subsequent edits to the newly added row. */
  async function addService(name: string) {
    await user.click(button("Add service"));
    const row = addedRow(/^Service \d+$/);
    await user.type(row.getByLabelText("Service name"), name);
    return row;
  }

  /** Fill the cash payment fields for a standalone service. */
  async function payServiceSeparately(
    service: ReturnType<typeof within>,
    {
      paymentId,
      frequency,
      amount,
      due,
      remaining,
    }: Pick<ServiceDraft, "paymentId" | "frequency" | "amount" | "due" | "remaining">,
  ) {
    await user.selectOptions(service.getByLabelText("Payment account"), paymentId);
    await user.selectOptions(service.getByLabelText("Frequency"), frequency);
    await user.type(service.getByLabelText(/Full amount \(CAD/), amount);
    await user.type(service.getByLabelText(/Due date/), due);
    const paid = remaining === "0" ? "Paid" : "Partly paid";
    const name = remaining === amount ? "Unpaid" : paid;
    await user.click(service.getByRole("radio", { name }));
    if (name === "Partly paid") {
      await user.type(service.getByLabelText(/Still to pay/), remaining);
    }
  }

  return {
    user,
    saves,
    saveAndResume,
    addTwiceMonthlyIncome,
    addBill,
    addPendingStatement,
    addService,
    payServiceSeparately,
  };
}
