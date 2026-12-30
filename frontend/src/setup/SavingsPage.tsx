import type { AccountDraft } from "../api/generated";
import { cadToCents, rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { money, monthLabel } from "../utils";
import { PlanRows } from "./PlanRows";
import {
  answerError,
  dueError,
  type PlanDraft,
  planAmount,
  remainingError,
  type SavingsDraft,
} from "./planDraft";
import { ContributionFields, destinations, newContribution } from "./SavingsTransfer";

/** Check the full amount, outstanding portion and links even after edits on other pages. */
export function validateSavings(draft: PlanDraft) {
  const { savings, accounts } = draft;
  const existing = accounts.some((a) => a.kind === "savings");
  if (savings.existing !== (existing ? "listed" : "none")) {
    return "Confirm whether you have savings accounts.";
  }
  const error =
    answerError(savings, "a savings transfer") || planAmount({ value: savings.reserve });
  if (error) {
    return error;
  }
  for (const [index, row] of savings.rows.entries()) {
    const source = accounts.find((a) => a.id === row.sourceId && a.kind !== "card");
    const destination = destinations(accounts, row.sourceId).some(
      (a) => a.id === row.destinationId,
    );
    if (!row.name.trim() || !source || (row.destinationId && !destination)) {
      return `Savings transfer ${index + 1}. Check the name and accounts.`;
    }
    const issue =
      planAmount({ value: row.amount }) ||
      remainingError(row.remaining, row.amount) ||
      dueError(row.due, "monthly", draft.household.firstMonth);
    if (issue) {
      return `Savings transfer ${index + 1}. ${issue}`;
    }
  }
}

/** Confirm existing balances, schedule transfers and choose the reserve independently. */
export const SavingsPage = withFieldGroup({
  defaultValues: { answer: "", existing: "", reserve: "", rows: [] } as SavingsDraft,
  props: { accounts: [] as AccountDraft[], firstMonth: "" },
  render: ({ group, accounts, firstMonth }) => {
    const existing = accounts.filter((a) => a.kind === "savings");
    const existingAnswer = existing.length > 0 ? "listed" : "none";
    const month = monthLabel(firstMonth);
    return (
      <div className="space-y-5">
        <fieldset className="space-y-2 rounded-xl border border-line p-4">
          <legend className="px-1 font-semibold">1. What have you already saved?</legend>
          {existing.length > 0 ? (
            existing.map((a) => (
              <p key={a.id} className="text-sm font-medium wrap-anywhere">
                {a.name} · {money(cadToCents(a.balance))} on {a.balanceDate}
              </p>
            ))
          ) : (
            <p className="text-sm text-muted">You haven’t added a savings account.</p>
          )}
          <p className="text-sm text-muted">
            Go back to Accounts to add a savings account or change a balance.
          </p>
          <group.AppField
            name="existing"
            validators={rowValidators(({ value }) =>
              value === existingAnswer ? undefined : "Confirm whether you have savings accounts.",
            )}
          >
            {(field) => (
              <field.ConfirmField
                answer={existingAnswer}
                label={
                  existing.length > 0
                    ? "These savings balances are correct"
                    : "I have no savings accounts"
                }
              />
            )}
          </group.AppField>
        </fieldset>
        <fieldset className="space-y-3 rounded-xl border border-line p-4">
          <legend className="px-1 font-semibold">
            2. What will you put into savings in {month}?
          </legend>
          <p className="text-sm text-muted">
            Add one transfer per deposit into savings, including any you’ve already made in {month}.
            This is a plan only. No money moves.
          </p>
          <group.Field name="rows" mode="array">
            {(rows) => (
              <group.Subscribe selector={(state) => state.values}>
                {(section) => (
                  <PlanRows
                    section={section}
                    label="Savings transfer"
                    noneLabel="I’m not putting money into savings this month"
                    add={() => rows.pushValue(newContribution())}
                    remove={(index) => void rows.removeValue(index)}
                    moveUp={(index) => rows.swapValues(index - 1, index)}
                    changeAnswer={(value) => group.setFieldValue("answer", value)}
                  >
                    {(_, index) => (
                      <ContributionFields
                        key={index}
                        form={group}
                        fields={`rows[${index}]`}
                        accounts={accounts}
                        firstMonth={firstMonth}
                      />
                    )}
                  </PlanRows>
                )}
              </group.Subscribe>
            )}
          </group.Field>
        </fieldset>
        <fieldset className="space-y-2 rounded-xl border border-line p-4">
          <legend className="px-1 font-semibold">
            3. How much should stay in your spending accounts?
          </legend>
          <p className="text-sm text-muted">
            A cash reserve is money you want to leave untouched after bills and savings transfers.
            It stays in your account. Enter 0 if you don’t need a cushion.
          </p>
          <group.AppField name="reserve" validators={rowValidators(planAmount)}>
            {(field) => <field.CadField label="Cash reserve" maxLength={64} />}
          </group.AppField>
          <p className="text-sm text-muted">
            For example, if you have $800 left and keep $500 in reserve, you have $300 to spend.
          </p>
        </fieldset>
      </div>
    );
  },
});
