import type { AccountDraft, ContributionDraft } from "../api/generated";
import { rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { AccountOptions } from "./CostFields";
import { dueError, planAmount, remainingError } from "./planDraft";
import { billingRange } from "./planValues";

/** Start a transfer with a stable identity and no implied amount or payment status. */
export function newContribution(): ContributionDraft {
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
export function destinations(accounts: AccountDraft[], sourceId: string) {
  return accounts.filter((a) => a.kind !== "card" && !a.spending && a.id !== sourceId);
}

/** Keep the source, optional destination and remaining amount linked to each transfer. */
export const ContributionFields = withFieldGroup({
  defaultValues: newContribution(),
  props: { accounts: [] as AccountDraft[], firstMonth: "" },
  render: ({ group, accounts, firstMonth }) => {
    const sources = accounts.filter((a) => a.kind !== "card");
    return (
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <group.AppField
          name="name"
          validators={rowValidators(({ value }) =>
            value.trim() ? undefined : "Name this transfer.",
          )}
        >
          {(field) => <field.TextField label="What are you saving for?" maxLength={120} />}
        </group.AppField>
        <group.AppField
          name="due"
          validators={rowValidators(({ value }) => dueError(value, "monthly", firstMonth))}
        >
          {(field) => (
            <field.DateField
              label="Transfer date"
              bounds={billingRange("monthly", firstMonth)}
              maxLength={16}
            />
          )}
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
                    <option value="">Another destination</option>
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
          {(field) => <field.CadField label="Total to save" maxLength={64} />}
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
        <p className="text-sm text-muted sm:col-span-2">
          Saving $200 and already moved $75? Enter $200 total and $125 still to transfer. Enter 0 if
          you’ve moved it all.
        </p>
      </div>
    );
  },
});
