import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { vi } from "vitest";
import { cadDraft, requiredDate } from "../src/forms/drafts";
import { useAppForm } from "../src/forms/form";
import {
  IncomeFields,
  type IncomeSourceDraft,
  incomeToCents,
  type RejectedAmount,
} from "../src/forms/IncomeFields";

const accounts = [
  { id: "a", name: "Everyday" },
  { id: "b", name: "Savings" },
];
export const salary = { id: "salary", name: "Salary", amount: cadDraft(250000), accountId: "a" };
export const contract = { id: "contract", name: "Contract", amount: "50", accountId: "b" };

/** Exercise a section inside a parent form without coupling the controls to wizard navigation. */
function Editor({
  sources,
  submit,
  reject = false,
}: {
  sources: IncomeSourceDraft[];
  submit: (values: unknown) => void;
  reject?: boolean;
}) {
  const section = useRef<HTMLFormElement>(null);
  const [rejected, setRejected] = useState<RejectedAmount>();
  const form = useAppForm({
    defaultValues: {
      household: "",
      income: { sources, knownPayday: false, payday: "" },
    },
  });
  return (
    <>
      <form.AppField name="household" validators={{ onSubmit: () => "Enter a household name." }}>
        {(field) => <field.TextField label="Household" />}
      </form.AppField>
      <form.FormGroup
        name="income"
        validators={{
          onSubmit: ({ value }) => (value.sources.length > 0 ? undefined : "Add a source."),
        }}
        onGroupSubmitInvalid={() =>
          section.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
        }
        onGroupSubmit={({ value }) => {
          if (reject) {
            const { id, amount } = value.sources[0];
            setRejected({ id, amount, message: "Check this amount." });
            return;
          }
          submit({ sources: value.sources.map(incomeToCents), payday: value.payday });
        }}
      >
        {(group) => (
          <form
            ref={section}
            onSubmit={(event) => {
              event.preventDefault();
              void group.handleSubmit();
            }}
          >
            <IncomeFields form={form} fields="income" accounts={accounts} rejected={rejected} />
            <form.AppField
              name="income.knownPayday"
              listeners={{
                onChange: ({ value }) => {
                  if (!value) {
                    form.setFieldValue("income.payday", "");
                  }
                },
              }}
            >
              {(field) => <field.CheckboxField label="I know the payday" />}
            </form.AppField>
            <form.Subscribe selector={(state) => state.values.income.knownPayday}>
              {(known) => (
                <form.AppField
                  name="income.payday"
                  validators={{
                    onChangeListenTo: ["income.knownPayday"],
                    onChange: ({ value }) =>
                      form.getFieldValue("income.knownPayday")
                        ? requiredDate({ value })
                        : undefined,
                  }}
                >
                  {(field) => known && <field.DateField label="Payday" />}
                </form.AppField>
              )}
            </form.Subscribe>
            <div role="alert">{group.state.meta.errors.join(" ")}</div>
            <button type="submit">Continue</button>
          </form>
        )}
      </form.FormGroup>
    </>
  );
}

/** Mount a fresh form and expose its submission callback. */
export function openEditor(sources = [salary], reject = false) {
  const submit = vi.fn();
  const user = userEvent.setup();
  render(<Editor sources={sources} submit={submit} reject={reject} />);
  return { user, submit, proceed: screen.getByRole("button", { name: "Continue" }) };
}
