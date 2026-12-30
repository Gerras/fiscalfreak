import { Button } from "../components/ui";
import { cadToCents, planAmount, rowValidators } from "./drafts";
import { withFieldGroup } from "./form";

/** Keep source identity, destination and raw amount together when rows move. */
export interface IncomeSourceDraft {
  id: string;
  name: string;
  accountId: string;
  amount: string;
}

/** Identify a rejected value independently of its current position in the array. */
export interface RejectedAmount {
  id: string;
  amount: string;
  message: string;
}

/** Convert only complete income rows at the submission boundary. */
export function incomeToCents(source: IncomeSourceDraft) {
  const amount = cadToCents(source.amount);
  if (amount == null || amount < 0) {
    throw new RangeError("Invalid income amount");
  }
  return { ...source, amount };
}

/** Reuse the basic income controls for both individual and scheduled sources. */
export const IncomeSourceFields = withFieldGroup({
  defaultValues: { sources: [] as IncomeSourceDraft[] },
  props: {
    accounts: [] as { id: string; name: string }[],
    rejected: undefined as RejectedAmount | undefined,
    amountLabel: "Take-home pay",
    index: 0,
  },
  render: ({ group, accounts, rejected, amountLabel, index }) => (
    <>
      <group.AppField
        name={`sources[${index}].name`}
        validators={rowValidators(({ value }) =>
          value.trim() ? undefined : "Enter a source name.",
        )}
      >
        {(field) => <field.TextField label="Source" maxLength={120} />}
      </group.AppField>
      <group.AppField name={`sources[${index}].amount`} validators={rowValidators(planAmount)}>
        {(field) => (
          <field.CadField
            label={amountLabel}
            maxLength={64}
            error={
              rejected?.id === group.getFieldValue(`sources[${index}].id`) &&
              rejected.amount === field.state.value
                ? rejected.message
                : undefined
            }
          />
        )}
      </group.AppField>
      <group.AppField
        name={`sources[${index}].accountId`}
        validators={rowValidators(({ value }) =>
          accounts.some((account) => account.id === value) ? undefined : "Select an account.",
        )}
      >
        {(field) => (
          <field.SelectField label="Deposit account">
            <option value="">Choose an account</option>
            {field.state.value && !accounts.some(({ id }) => id === field.state.value) && (
              <option value={field.state.value} disabled>
                Account unavailable
              </option>
            )}
            {accounts.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </field.SelectField>
        )}
      </group.AppField>
    </>
  ),
});

/** Share the source editor between a nested section and a standalone form. */
export const IncomeFields = withFieldGroup({
  defaultValues: { sources: [] as IncomeSourceDraft[] },
  props: {
    accounts: [] as { id: string; name: string }[],
    rejected: undefined as RejectedAmount | undefined,
  },
  render: ({ group, accounts, rejected }) => (
    <group.Field name="sources" mode="array">
      {(sources) => (
        <div className="grid gap-4">
          {sources.state.value.map((source, index) => (
            <fieldset key={source.id} className="grid min-w-0 gap-3">
              <legend className="font-medium">Income source {index + 1}</legend>
              <IncomeSourceFields
                form={group}
                fields={{ sources: "sources" }}
                index={index}
                accounts={accounts}
                rejected={rejected}
                amountLabel="Take-home pay"
              />
              <div className="flex flex-wrap gap-2">
                <Button disabled={index === 0} onClick={() => sources.swapValues(index - 1, index)}>
                  Move up
                </Button>
                <Button
                  onClick={() => {
                    void sources.removeValue(index);
                  }}
                >
                  Remove
                </Button>
              </div>
            </fieldset>
          ))}
          <Button
            onClick={() =>
              sources.pushValue({ id: crypto.randomUUID(), name: "", amount: "", accountId: "" })
            }
          >
            Add income source
          </Button>
        </div>
      )}
    </group.Field>
  ),
});
