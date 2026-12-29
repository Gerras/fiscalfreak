import type {
  AccountDraft,
  BillDraft,
  ContributionDraft,
  IncomeDraft,
  OnboardingDraft,
  ServiceDraft,
} from "../api/generated";
import { dueError, payDayError, paydayError, planAmount, remainingError } from "./planValues";

export { dueError, payDayError, paydayError, planAmount, remainingError };

/** Require a deliberate answer even when there are no rows. */
export interface PlanSection<T> {
  answer: "" | "none" | "listed";
  rows: T[];
}

/** Confirm existing balances separately from new transfers and retained spending cash. */
export interface SavingsDraft extends PlanSection<ContributionDraft> {
  existing: "" | "none" | "listed";
  reserve: string;
}

/** Give the wizard complete section types while accepting drafts from earlier versions. */
export interface PlanDraft extends OnboardingDraft {
  income: PlanSection<IncomeDraft>;
  bills: PlanSection<BillDraft>;
  services: PlanSection<ServiceDraft>;
  savings: SavingsDraft;
}

/** Supply missing sections without changing saved answers or partial text. */
export function normalizeDraft(draft: OnboardingDraft): PlanDraft {
  return {
    ...draft,
    income: { answer: "", rows: [], ...draft.income },
    bills: { answer: "", rows: [], ...draft.bills },
    services: { answer: "", rows: [], ...draft.services },
    savings: { answer: "", existing: "", reserve: "", rows: [], ...draft.savings },
  };
}

/** Verify that an explicit answer agrees with the current rows. */
export function answerError(section: PlanSection<unknown>, label: string) {
  if (section.answer !== (section.rows.length > 0 ? "listed" : "none")) {
    return `Add ${label} or confirm you have none.`;
  }
}

/** Check that a cash destination or funding account is still available. */
function cashAccount(accounts: AccountDraft[], id: string) {
  return accounts.some((account) => account.id === id && account.kind !== "card");
}

/** Validate an income source independently of the mounted form controls. */
function incomeError(row: IncomeDraft, draft: PlanDraft) {
  if (!row.name.trim() || !cashAccount(draft.accounts, row.accountId)) {
    return "Enter a source name and choose a deposit account.";
  }
  const amount = planAmount({ value: row.amount });
  if (amount) {
    return amount;
  }
  if (!row.frequency) {
    return "Choose a pay schedule.";
  }
  if (row.frequency === "monthly" || row.frequency === "twice-monthly") {
    if (row.payday || (row.frequency === "monthly" && row.secondDay)) {
      return "Check the monthly pay schedule.";
    }
    if (row.frequency === "twice-monthly" && Number(row.day) === Number(row.secondDay)) {
      return "Choose two different pay days.";
    }
    return (
      payDayError({ value: row.day }) ||
      (row.frequency === "twice-monthly" ? payDayError({ value: row.secondDay }) : undefined)
    );
  }
  if (row.day || row.secondDay) {
    return "Check the pay schedule.";
  }
  return paydayError(row.payday, row.frequency, draft.household.firstMonth);
}

/** Check every income source before leaving the page or using a resumed draft. */
export function validateIncome(draft: PlanDraft) {
  const error = answerError(draft.income, "an income source");
  if (error) {
    return error;
  }
  for (const [index, row] of draft.income.rows.entries()) {
    const issue = incomeError(row, draft);
    if (issue) {
      return `Income source ${index + 1}. ${issue}`;
    }
  }
}

/** Check costs against the month in which cash is actually due. */
function costError(row: BillDraft | ServiceDraft, firstMonth: string, card = false) {
  const amount = planAmount({ value: row.amount });
  if (amount) {
    return amount;
  }
  if (card) {
    return row.due || row.remaining ? "Check the card payment details." : undefined;
  }
  const date = dueError(row.due, row.frequency, firstMonth);
  if (date) {
    return date;
  }
  if (!row.due.startsWith(firstMonth)) {
    return row.remaining ? "Clear the remaining amount for a later bill." : undefined;
  }
  return remainingError(row.remaining, row.amount);
}

/** Ensure each card is counted once, even when several share one statement. */
export function validateBills(draft: PlanDraft) {
  const error = answerError(draft.bills, "a bill");
  if (error) {
    return error;
  }
  const cards = new Set(draft.accounts.filter((a) => a.kind === "card").map((a) => a.id));
  const firstMonth = draft.household.firstMonth;
  for (const [index, bill] of draft.bills.rows.entries()) {
    const label = `Bill ${index + 1}.`;
    if (!bill.name.trim() || !cashAccount(draft.accounts, bill.fundingId)) {
      return `${label} Enter a name and choose a funding account.`;
    }
    if (bill.cardIds.length > 0) {
      if (bill.frequency || bill.estimated || !bill.cardIds.every((id) => cards.delete(id))) {
        return `${label} Check the statement's card links.`;
      }
      if (bill.awaitingStatement) {
        if (bill.amount || bill.remaining || (bill.due && dueError(bill.due, "", firstMonth))) {
          return `${label} Check the pending statement details.`;
        }
        continue;
      }
    } else if (!bill.frequency || bill.awaitingStatement) {
      return `${label} Choose a frequency or link a card statement.`;
    }
    const issue = costError(bill, firstMonth);
    if (issue) {
      return `${label} ${issue}`;
    }
  }
  if (cards.size > 0) {
    return "Add a statement for each card or link it to an existing statement.";
  }
}

/** A linked service inherits the bill's schedule, amount and payment account. */
export function validateServices(draft: PlanDraft) {
  const error = answerError(draft.services, "a service");
  if (error) {
    return error;
  }
  const bills = new Set(
    draft.bills.rows.filter((row) => row.cardIds.length === 0).map((row) => row.id),
  );
  for (const [index, row] of draft.services.rows.entries()) {
    const label = `Service ${index + 1}.`;
    if (!row.name.trim()) {
      return `${label} Enter a name.`;
    }
    if (row.billId) {
      if (
        !bills.delete(row.billId) ||
        row.paymentId ||
        row.frequency ||
        row.estimated ||
        row.amount ||
        row.remaining ||
        row.due
      ) {
        return `${label} Choose one available bill or enter separate payment details.`;
      }
      continue;
    }
    const account = draft.accounts.find((a) => a.id === row.paymentId);
    if (!account || !row.frequency) {
      return `${label} Choose a payment account and frequency.`;
    }
    const issue = costError(row, draft.household.firstMonth, account.kind === "card");
    if (issue) {
      return `${label} ${issue}`;
    }
  }
}
