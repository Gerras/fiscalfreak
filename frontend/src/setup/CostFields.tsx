import type { AccountDraft, BillDraft } from "../api/generated";
import { requiredDate, rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { dueError, planAmount, remainingError } from "./planDraft";

export const emptyCost = {
  amount: "",
  frequency: "" as BillDraft["frequency"],
  estimated: false,
  due: "",
  remaining: "",
};

/** Keep stale funding choices visible until the user selects a valid account. */
export function AccountOptions({
  accounts,
  selected,
}: {
  accounts: AccountDraft[];
  selected: string;
}) {
  return (
    <>
      <option value="">Choose an account</option>
      {selected && !accounts.some((account) => account.id === selected) && (
        <option value={selected} disabled>
          Account unavailable
        </option>
      )}
      {accounts.map((account) => (
        <option key={account.id} value={account.id}>
          {account.name}
        </option>
      ))}
    </>
  );
}

/** Share a cost schedule between a bill and a standalone service. */
export const CostFields = withFieldGroup({
  defaultValues: emptyCost,
  props: { firstMonth: "", statement: false, awaiting: false, card: false },
  render: ({ group, firstMonth, statement, awaiting, card }) => (
    <>
      {!statement && (
        <group.AppField
          name="frequency"
          validators={rowValidators(({ value }) => (value ? undefined : "Choose a frequency."))}
          listeners={{
            onChange: () => {
              group.setFieldValue("due", "");
              group.setFieldValue("remaining", "");
            },
          }}
        >
          {(field) => (
            <field.SelectField label="Frequency">
              <option value="">Choose a frequency</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
            </field.SelectField>
          )}
        </group.AppField>
      )}
      {!awaiting && (
        <group.AppField name="amount" validators={rowValidators(planAmount)}>
          {(field) => <field.CadField label="Amount" maxLength={64} />}
        </group.AppField>
      )}
      {!card && (
        <>
          <group.AppField
            name="due"
            validators={{
              ...rowValidators(({ value }) =>
                awaiting && !value
                  ? undefined
                  : dueError(value, group.getFieldValue("frequency"), firstMonth),
              ),
              onChangeListenTo: ["frequency"],
            }}
            listeners={{
              onChange: ({ value }) => {
                if (!requiredDate({ value }) && !value.startsWith(firstMonth)) {
                  group.setFieldValue("remaining", "");
                }
              },
            }}
          >
            {(field) => (
              <field.DateField
                label={awaiting ? "Due date (optional)" : "Due date"}
                maxLength={16}
              />
            )}
          </group.AppField>
          {!awaiting && (
            <group.Subscribe selector={(state) => state.values?.due}>
              {(due) =>
                (requiredDate({ value: due }) || due.startsWith(firstMonth)) && (
                  <group.AppField
                    name="remaining"
                    validators={{
                      ...rowValidators(({ value }) =>
                        remainingError(value, group.getFieldValue("amount")),
                      ),
                      onChangeListenTo: ["amount"],
                    }}
                  >
                    {(field) => <field.CadField label="Remaining" maxLength={64} />}
                  </group.AppField>
                )
              }
            </group.Subscribe>
          )}
        </>
      )}
      {!statement && (
        <group.AppField name="estimated">
          {(field) => <field.CheckboxField label="Estimated amount" />}
        </group.AppField>
      )}
    </>
  ),
});
