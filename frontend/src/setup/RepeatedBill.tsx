import type { BillDraft } from "../api/generated";
import { cadToCents, requiredDate, rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { describeDays, paymentDays } from "../forms/schedule";
import { money, monthLabel } from "../utils";
import { PaymentStatus } from "./PaymentStatus";
import { PayDayOptions, WeekdayOptions } from "./PaySchedule";
import { billTotal, payDayError, planAmount, remainingError } from "./planValues";

/** Keep one per-payment price and one outstanding balance for the entire month. */
export const RepeatedBill = withFieldGroup({
  defaultValues: { amount: "", due: "", remaining: "" } as Pick<
    BillDraft,
    "amount" | "due" | "remaining" | "day" | "secondDay"
  >,
  props: { month: "", bill: {} as BillDraft },
  render: ({ group, month, bill }) => {
    const days = paymentDays(month, bill);
    const total = billTotal(bill.amount, days.length);
    const weekly = bill.frequency === "weekly";
    /** A new schedule needs a fresh payment status. */
    const reset = () => group.setFieldValue("remaining", "");
    return (
      <>
        <group.AppField
          name="amount"
          validators={rowValidators(
            ({ value }) =>
              planAmount({ value }) ||
              (days.length > 0 && planAmount({ value: billTotal(value, days.length) })
                ? "This month's total exceeds the amount limit."
                : undefined),
          )}
        >
          {(field) => <field.CadField label="Amount per payment" />}
        </group.AppField>
        {bill.frequency === "twice-monthly" ? (
          <>
            <group.AppField
              name="day"
              validators={{ onChange: ({ value }) => payDayError({ value: value ?? "" }) }}
              listeners={{ onChange: reset }}
            >
              {(field) => (
                <field.SelectField label="First payment day">
                  <PayDayOptions value={field.state.value ?? ""} />
                </field.SelectField>
              )}
            </group.AppField>
            <group.AppField
              name="secondDay"
              validators={{
                onChange: ({ value }) =>
                  payDayError({ value: value ?? "" }) ||
                  (Number(value) === Number(group.getFieldValue("day"))
                    ? "Choose two different payment days."
                    : undefined),
                onChangeListenTo: ["day"],
              }}
              listeners={{ onChange: reset }}
            >
              {(field) => (
                <field.SelectField label="Second payment day">
                  <PayDayOptions value={field.state.value ?? ""} />
                </field.SelectField>
              )}
            </group.AppField>
          </>
        ) : (
          <group.AppField
            name="due"
            validators={rowValidators(({ value }) =>
              weekly && requiredDate({ value }) ? "Choose a weekday." : requiredDate({ value }),
            )}
            listeners={{ onChange: reset }}
          >
            {(field) =>
              weekly ? (
                <field.SelectField label="Which weekday is it due?">
                  <WeekdayOptions month={month} value={field.state.value} />
                </field.SelectField>
              ) : (
                <div className="space-y-1">
                  <field.DateField
                    label="One scheduled payment"
                    maxLength={16}
                    initialMonth={month}
                  />
                  <p className="text-sm text-muted">
                    Pick one regular due date. Payments repeat every other week on that weekday.
                  </p>
                </div>
              )
            }
          </group.AppField>
        )}
        {days.length > 0 && (
          <>
            <p
              aria-live="polite"
              className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-brand sm:col-span-2"
            >
              <strong>Payments in {monthLabel(month)}</strong> · {describeDays(month, days)}
              {total && (
                <span className="block font-medium">
                  {days.length} payments · {money(cadToCents(total))} total
                </span>
              )}
            </p>
            <group.AppField
              name="remaining"
              validators={{
                ...rowValidators(({ value }) =>
                  remainingError(value, billTotal(group.getFieldValue("amount"), days.length)),
                ),
                onChangeListenTo: ["amount"],
              }}
            >
              {(field) => (
                <div className="sm:col-span-2">
                  <PaymentStatus
                    key={`${bill.due}-${bill.day}-${bill.secondDay}`}
                    amount={total}
                    remaining={field.state.value}
                    change={field.handleChange}
                    invalid={field.state.meta.errors.length > 0}
                    monthly
                  >
                    <field.CadField label="Still to pay this month" />
                  </PaymentStatus>
                </div>
              )}
            </group.AppField>
          </>
        )}
      </>
    );
  },
});
