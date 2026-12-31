import type { AccountDraft, IncomeDraft } from "../api/generated";
import { rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { IncomeSourceFields } from "../forms/IncomeFields";
import { monthLabel } from "../utils";
import { PayDayOptions, PayPreview, WeekdayOptions } from "./PaySchedule";
import { PlanRows } from "./PlanRows";
import { type PlanSection, payDayError, paydayError } from "./planDraft";
import { billingRange } from "./planValues";

/** Start a source with its own schedule and stable identity. */
function newIncome(): IncomeDraft {
  return {
    id: crypto.randomUUID(),
    name: "",
    accountId: "",
    amount: "",
    frequency: "",
    day: "",
    secondDay: "",
    payday: "",
  };
}

/** Switch schedule fields together so hidden dates can never reappear on resume. */
const Schedule = withFieldGroup({
  defaultValues: { rows: [] as IncomeDraft[] },
  props: { index: 0, firstMonth: "" },
  render: ({ group, index, firstMonth }) => {
    const row = `rows[${index}]` as const;
    return (
      <>
        <group.AppField
          name={`${row}.frequency`}
          validators={rowValidators(({ value }) => (value ? undefined : "Choose a pay schedule."))}
          listeners={{
            onChange: () => {
              group.setFieldValue(`${row}.day`, "");
              group.setFieldValue(`${row}.secondDay`, "");
              group.setFieldValue(`${row}.payday`, "");
            },
          }}
        >
          {(field) => (
            <field.SelectField label="Pay schedule">
              <option value="">Choose a schedule</option>
              <option value="weekly">Weekly</option>
              <option value="biweekly">Every two weeks</option>
              <option value="twice-monthly">Twice monthly</option>
              <option value="monthly">Monthly</option>
              <option value="irregular">Irregular estimate</option>
            </field.SelectField>
          )}
        </group.AppField>
        <group.Subscribe selector={(state) => state.values.rows[index]?.frequency}>
          {(frequency) => {
            if (!frequency) {
              return null;
            }
            if (frequency === "monthly" || frequency === "twice-monthly") {
              return (
                <>
                  <group.AppField name={`${row}.day`} validators={rowValidators(payDayError)}>
                    {(field) => (
                      <field.SelectField label="Pay day (1–31)">
                        <PayDayOptions value={field.state.value} />
                      </field.SelectField>
                    )}
                  </group.AppField>
                  {frequency === "twice-monthly" && (
                    <group.AppField
                      name={`${row}.secondDay`}
                      validators={{
                        ...rowValidators(
                          ({ value }) =>
                            payDayError({ value }) ||
                            (Number(value) === Number(group.getFieldValue(`${row}.day`))
                              ? "Choose two different pay days."
                              : undefined),
                        ),
                        onChangeListenTo: [`${row}.day`],
                      }}
                    >
                      {(field) => (
                        <field.SelectField label="Second pay day (1–31)">
                          <PayDayOptions value={field.state.value} />
                        </field.SelectField>
                      )}
                    </group.AppField>
                  )}
                </>
              );
            }
            return (
              <group.AppField
                name={`${row}.payday`}
                validators={rowValidators(({ value }) => paydayError(value, frequency, firstMonth))}
              >
                {(field) =>
                  frequency === "weekly" ? (
                    <field.SelectField label="Which weekday are you paid?">
                      <WeekdayOptions month={firstMonth} value={field.state.value} />
                    </field.SelectField>
                  ) : (
                    <div className="space-y-1">
                      <field.DateField
                        label={
                          frequency === "irregular"
                            ? "Expected payday (optional)"
                            : "One scheduled payday"
                        }
                        initialMonth={firstMonth}
                        bounds={
                          frequency === "irregular"
                            ? billingRange("monthly", firstMonth)
                            : undefined
                        }
                        maxLength={16}
                      />
                      {frequency !== "irregular" && (
                        <p className="text-sm text-muted">
                          Choose one regular payday so we know which weeks you get paid. We’ll use
                          that weekday every other week.
                        </p>
                      )}
                    </div>
                  )
                }
              </group.AppField>
            );
          }}
        </group.Subscribe>
      </>
    );
  },
});

/** Collect take-home pay and a destination for every income source. */
export const IncomePage = withFieldGroup({
  defaultValues: { answer: "", rows: [] } as PlanSection<IncomeDraft>,
  props: { accounts: [] as AccountDraft[], firstMonth: "" },
  render: ({ group, accounts, firstMonth }) => (
    <group.Field name="rows" mode="array">
      {(rows) => (
        <group.Subscribe selector={(state) => state.values}>
          {(section) => (
            <div className="space-y-4">
              <p className="text-sm text-muted">
                Enter take-home pay per deposit. For irregular income, estimate the total for{" "}
                {monthLabel(firstMonth)}. Choose Twice monthly if you’re paid on two fixed dates
                each month.
              </p>
              <PlanRows
                section={section}
                label="Income source"
                noneLabel="No income"
                add={() => rows.pushValue(newIncome())}
                remove={(index) => void rows.removeValue(index)}
                moveUp={(index) => rows.swapValues(index - 1, index)}
                changeAnswer={(value) => group.setFieldValue("answer", value)}
              >
                {(source, index) => (
                  <div className="grid items-start gap-3 sm:grid-cols-2">
                    <IncomeSourceFields
                      form={group}
                      fields={{ sources: "rows" }}
                      index={index}
                      rejected={undefined}
                      accounts={accounts.filter((account) => account.kind !== "card")}
                      amountLabel={
                        source.frequency === "irregular" ? "Monthly estimate" : "Take-home pay"
                      }
                    />
                    <Schedule
                      form={group}
                      fields={{ rows: "rows" }}
                      index={index}
                      firstMonth={firstMonth}
                    />
                    <PayPreview source={source} month={firstMonth} />
                  </div>
                )}
              </PlanRows>
            </div>
          )}
        </group.Subscribe>
      )}
    </group.Field>
  ),
});
