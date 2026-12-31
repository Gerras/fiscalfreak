import { useContext } from "react";
import type { AccountDraft, BillDraft, ServiceDraft } from "../api/generated";
import { requiredDate, rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { repeats } from "../forms/schedule";
import { PaymentStatus } from "./PaymentStatus";
import { billingRange, dueError, dueWindow, planAmount, remainingError } from "./planValues";
import { RepeatedBill } from "./RepeatedBill";
import { SavedPlanContext } from "./SavedPlanContext";

export const emptyCost = {
  amount: "",
  frequency: "" as ServiceDraft["frequency"],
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
  defaultValues: emptyCost as Pick<BillDraft, keyof typeof emptyCost | "day" | "secondDay">,
  props: {
    bill: undefined as BillDraft | undefined,
    firstMonth: "",
    statement: false,
    awaiting: false,
    card: false,
  },
  /** Respect saved service links and the fixed first month in Settings. */
  render: function CostForm({ group, bill, firstMonth, statement, awaiting, card }) {
    const saved = useContext(SavedPlanContext);
    const linked = saved?.services.rows.some((service) => service.billId === bill?.id);
    return (
      <>
        {!statement && (
          <group.AppField
            name="frequency"
            validators={rowValidators(({ value }) => (value ? undefined : "Choose a frequency."))}
            listeners={{
              onChange: () => {
                if (bill) {
                  group.setFieldValue("day", "");
                  group.setFieldValue("secondDay", "");
                }
                group.setFieldValue("due", "");
                group.setFieldValue("remaining", "");
              },
            }}
          >
            {(field) => (
              <field.SelectField label="Frequency">
                <option value="">Choose a frequency</option>
                {bill && !linked && (
                  <>
                    <option value="weekly">Weekly</option>
                    <option value="biweekly">Every two weeks</option>
                    <option value="twice-monthly">Twice monthly</option>
                  </>
                )}
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
              </field.SelectField>
            )}
          </group.AppField>
        )}
        {bill && !statement && repeats(bill.frequency) ? (
          <RepeatedBill
            key={`${bill.frequency}-${firstMonth}`}
            form={group}
            fields={{
              amount: "amount",
              day: "day",
              secondDay: "secondDay",
              due: "due",
              remaining: "remaining",
            }}
            month={firstMonth}
            bill={bill}
          />
        ) : (
          <>
            {!awaiting && (
              <group.AppField name="amount" validators={rowValidators(planAmount)}>
                {(field) => <field.CadField label="Full amount" />}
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
                              {!saved &&
                                (statement || frequency === "monthly") &&
                                " To use a different month, change First planning month in Household."}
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
                                  <field.CadField label="Still to pay" />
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
          </>
        )}
        {!statement && (
          <group.AppField name="estimated">
            {(field) => (
              <div className="space-y-1 sm:col-span-2">
                <field.CheckboxField label="This amount is an estimate" />
                <p className="text-sm text-muted">
                  Use your best guess for a variable cost, like electricity. We include it in the
                  forecast{saved ? "." : " and mark it as an estimate on Review."}
                </p>
              </div>
            )}
          </group.AppField>
        )}
      </>
    );
  },
});
