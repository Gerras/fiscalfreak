import type { AccountDraft, BillDraft } from "../api/generated";
import { requiredDate, rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { PaymentStatus } from "./PaymentStatus";
import { dueError, planAmount, remainingError } from "./planDraft";
import { billingRange, dueWindow } from "./planValues";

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
          {(field) => <field.CadField label="Full amount" maxLength={64} />}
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
              <group.Subscribe selector={(state) => state.values?.frequency}>
                {(frequency) => (
                  <div className="space-y-1">
                    <field.DateField
                      label={awaiting ? "Due date (optional)" : "Due date"}
                      bounds={billingRange(frequency, firstMonth)}
                      maxLength={16}
                    />
                    {(statement || frequency) && (
                      <p className="text-sm text-muted">
                        {dueWindow(frequency, firstMonth)}. A past date is fine.
                        {frequency === "monthly" &&
                          " Use Carry forward in Monthly to reuse the amount in later months."}
                      </p>
                    )}
                  </div>
                )}
              </group.Subscribe>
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
                    {(field) => (
                      <group.Subscribe selector={(state) => state.values ?? emptyCost}>
                        {({ amount, frequency }) => (
                          <PaymentStatus
                            key={frequency}
                            amount={amount}
                            remaining={field.state.value}
                            invalid={field.state.meta.errors.length > 0}
                            change={field.handleChange}
                          >
                            <field.CadField label="Still to pay" maxLength={64} />
                          </PaymentStatus>
                        )}
                      </group.Subscribe>
                    )}
                  </group.AppField>
                )
              }
            </group.Subscribe>
          )}
        </>
      )}
      {!statement && (
        <group.AppField name="estimated">
          {(field) => (
            <div className="space-y-1 sm:col-span-2">
              <field.CheckboxField label="This amount is an estimate" />
              <p className="text-sm text-muted">
                Use your best guess for a variable cost, like electricity. We include it in the
                forecast and mark it as an estimate on Review.
              </p>
            </div>
          )}
        </group.AppField>
      )}
    </>
  ),
});
