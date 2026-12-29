import type { ReviewIssue } from "../api/generated";
import { validateAccounts } from "./AccountsFields";
import { cycleDay, planningMonth } from "./HouseholdFields";
import { type PlanDraft, validateBills, validateIncome, validateServices } from "./planDraft";
import { validateSavings } from "./SavingsPage";

/** Recheck each section in order, including fields that have unmounted since Continue. */
export function validatePlan(draft: PlanDraft): ReviewIssue | undefined {
  const household = draft.household;
  const name = household.name.trim() ? undefined : "Enter a household name.";
  const issues = {
    household:
      name ||
      planningMonth({ value: household.firstMonth }) ||
      cycleDay({ value: household.cycleDay }),
    accounts: validateAccounts(draft.accounts),
    income: validateIncome(draft),
    bills: validateBills(draft),
    services: validateServices(draft),
    savings: validateSavings(draft),
  };
  for (const [page, message] of Object.entries(issues)) {
    if (message) {
      return { page: page as ReviewIssue["page"], message };
    }
  }
}
