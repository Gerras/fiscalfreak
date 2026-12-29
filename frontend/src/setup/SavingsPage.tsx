import type { AccountDraft, ContributionDraft } from "../api/generated";
import { cadToCents, rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { money } from "../utils";
import { AccountOptions } from "./CostFields";
import { PlanRows } from "./PlanRows";
import {
  answerError,
  dueError,
  type PlanDraft,
  planAmount,
  remainingError,
  type SavingsDraft,
} from "./planDraft";

/** Start a transfer with a stable identity and no implied amount or payment status. */
function newContribution(): ContributionDraft {
  return {
    id: crypto.randomUUID(),
    name: "",
    sourceId: "",
    destinationId: "",
    amount: "",
    remaining: "",
    due: "",
  };
}

/** A destination must stay outside spending cash and differ from the source. */
function destinations(accounts: AccountDraft[], sourceId: string) {
  return accounts.filter((a) => a.kind !== "card" && !a.spending && a.id !== sourceId);
}

/** Check the full amount, outstanding portion and links even after edits on other pages. */
export function validateSavings(draft: PlanDraft) {
  const { savings, accounts } = draft;
  const existing = accounts.some((a) => a.kind === "savings");
  if (savings.existing !== (existing ? "listed" : "none")) {
    return "Confirm your existing savings.";
  }
  const error = answerError(savings, "a contribution") || planAmount({ value: savings.reserve });
  if (error) {
    return error;
  }
  for (const [index, row] of savings.rows.entries()) {
    const source = accounts.find((a) => a.id === row.sourceId && a.kind !== "card");
    const destination = destinations(accounts, row.sourceId).some(
      (a) => a.id === row.destinationId,
    );
    if (!row.name.trim() || !source || (row.destinationId && !destination)) {
      return `Contribution ${index + 1}. Check the name and accounts.`;
    }
    const issue =
      planAmount({ value: row.amount }) ||
      remainingError(row.remaining, row.amount) ||
      dueError(row.due, "monthly", draft.household.firstMonth);
    if (issue) {
      return `Contribution ${index + 1}. ${issue}`;
    }
  }
}

/** Keep the source, optional destination and remaining amount linked to each transfer. */
const ContributionFields = withFieldGroup({
  defaultValues: newContribution(),
  props: { accounts: [] as AccountDraft[], firstMonth: "" },
  render: ({ group, accounts, firstMonth }) => {
    const sources = accounts.filter((a) => a.kind !== "card");
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <group.AppField
          name="name"
          validators={rowValidators(({ value }) =>
            value.trim() ? undefined : "Name this contribution.",
          )}
        >
          {(field) => <field.TextField label="Contribution name" maxLength={120} />}
        </group.AppField>
        <group.AppField
          name="due"
          validators={rowValidators(({ value }) => dueError(value, "monthly", firstMonth))}
        >
          {(field) => <field.DateField label="Transfer date" maxLength={16} />}
        </group.AppField>
        <group.AppField
          name="sourceId"
          validators={rowValidators(({ value }) =>
            sources.some((a) => a.id === value) ? undefined : "Choose a funding account.",
          )}
          listeners={{
            onChange: ({ value }) => {
              if (value === group.getFieldValue("destinationId")) {
                group.setFieldValue("destinationId", "");
              }
            },
          }}
        >
          {(field) => (
            <field.SelectField label="From account">
              <AccountOptions accounts={sources} selected={field.state.value} />
            </field.SelectField>
          )}
        </group.AppField>
        <group.Subscribe selector={(state) => state.values.sourceId}>
          {(sourceId) => {
            const options = destinations(accounts, sourceId);
            return (
              <group.AppField
                name="destinationId"
                validators={{
                  ...rowValidators(({ value }) =>
                    !value || options.some((a) => a.id === value)
                      ? undefined
                      : "Choose a different destination outside spending cash.",
                  ),
                  onChangeListenTo: ["sourceId"],
                }}
              >
                {(field) => (
                  <field.SelectField label="To account (optional)">
                    <option value="">No linked account</option>
                    {field.state.value && !options.some((a) => a.id === field.state.value) && (
                      <option value={field.state.value} disabled>
                        Account unavailable
                      </option>
                    )}
                    {options.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </field.SelectField>
                )}
              </group.AppField>
            );
          }}
        </group.Subscribe>
        <group.AppField name="amount" validators={rowValidators(planAmount)}>
          {(field) => <field.CadField label="Planned amount" maxLength={64} />}
        </group.AppField>
        <group.AppField
          name="remaining"
          validators={{
            ...rowValidators(({ value }) => remainingError(value, group.getFieldValue("amount"))),
            onChangeListenTo: ["amount"],
          }}
        >
          {(field) => <field.CadField label="Still to transfer" maxLength={64} />}
        </group.AppField>
      </div>
    );
  },
});

/** Confirm existing balances, schedule transfers and choose the reserve independently. */
export const SavingsPage = withFieldGroup({
  defaultValues: { answer: "", existing: "", reserve: "", rows: [] } as SavingsDraft,
  props: { accounts: [] as AccountDraft[], firstMonth: "" },
  render: ({ group, accounts, firstMonth }) => {
    const existing = accounts.filter((a) => a.kind === "savings");
    return (
      <div className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="font-semibold">Savings accounts</legend>
          {existing.map((a) => (
            <p key={a.id} className="text-sm text-muted wrap-anywhere">
              {a.name} · {money(cadToCents(a.balance))} on {a.balanceDate}
            </p>
          ))}
          <p className="text-sm text-muted">
            Use Accounts to add a savings account or change its balance.
          </p>
          <group.AppField
            name="existing"
            validators={rowValidators(({ value }) =>
              value === (existing.length > 0 ? "listed" : "none")
                ? undefined
                : "Confirm your existing savings.",
            )}
          >
            {(field) => (
              <field.SelectField label="Existing savings">
                <option value="">Choose an answer</option>
                <option value="listed" disabled={existing.length === 0}>
                  Confirm listed savings accounts
                </option>
                <option value="none" disabled={existing.length > 0}>
                  No existing savings
                </option>
              </field.SelectField>
            )}
          </group.AppField>
        </fieldset>
        <fieldset className="space-y-3">
          <legend className="font-semibold">Planned contributions</legend>
          <p className="text-sm text-muted">
            Enter the full transfer for {firstMonth}. If already transferred, enter zero for the
            amount still due.
          </p>
          <group.Field name="rows" mode="array">
            {(rows) => (
              <group.Subscribe selector={(state) => state.values}>
                {(section) => (
                  <PlanRows
                    section={section}
                    label="Contribution"
                    noneLabel="No planned contributions"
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
        <group.AppField name="reserve" validators={rowValidators(planAmount)}>
          {(field) => <field.CadField label="Cash reserve" maxLength={64} />}
        </group.AppField>
        <p className="text-sm text-muted">
          Keep this amount in spending cash as a cushion. Enter zero if you need no reserve.
        </p>
      </div>
    );
  },
});
