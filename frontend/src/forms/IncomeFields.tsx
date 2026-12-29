import type { AnyFieldApi } from "@tanstack/react-form";
import { Button } from "../components/ui";
import { cadToCents, requiredCad } from "./drafts";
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

/** Recheck touched inputs when a row moves and its indexed fields remount. */
function sourceValidators(validate: (input: { value: string }) => string | undefined) {
  return {
    onChange: validate,
    onMount: ({ value, fieldApi }: { value: string; fieldApi: AnyFieldApi }) =>
      fieldApi.state.meta.isTouched ? validate({ value }) : undefined,
  };
}

/** Validate take-home pay independently of the schedule. */
function incomeAmount({ value }: { value: string }) {
  const error = requiredCad({ value });
  if (error) {
    return error;
  }
  if (Number(value) < 0) {
    return "Enter a non-negative amount.";
  }
}

/** Convert only complete income rows at the submission boundary. */
export function incomeToCents(source: IncomeSourceDraft) {
  const amount = cadToCents(source.amount);
  if (amount == null || amount < 0) {
    throw new RangeError("Invalid income amount");
  }
  return { ...source, amount };
}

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
              <group.AppField
                name={`sources[${index}].name`}
                validators={sourceValidators(({ value }) =>
                  value.trim() ? undefined : "Enter a source name.",
                )}
              >
                {(field) => <field.TextField label="Source" />}
              </group.AppField>
              <group.AppField
                name={`sources[${index}].amount`}
                validators={sourceValidators(incomeAmount)}
              >
                {(field) => (
                  <field.CadField
                    label="Take-home pay"
                    error={
                      rejected?.id === source.id && rejected.amount === field.state.value
                        ? rejected.message
                        : undefined
                    }
                  />
                )}
              </group.AppField>
              <group.AppField
                name={`sources[${index}].accountId`}
                validators={sourceValidators(({ value }) =>
                  accounts.some((account) => account.id === value)
                    ? undefined
                    : "Select an account.",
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
