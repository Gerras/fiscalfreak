import { useContext } from "react";
import type { AccountDraft } from "../api/generated";
import { Button } from "../components/ui";
import { rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { AccountRemoval } from "./AccountRemoval";
import { balanceError, cardDay, dateError, endingError, newAccount } from "./accountDraft";
import { SavedPlanContext } from "./SavedPlanContext";

const accountLimit = 100;

/** Edit one account and clear answers that no longer apply after a change of type. */
const AccountFields = withFieldGroup({
  defaultValues: { accounts: [] as AccountDraft[] },
  props: { index: 0 },
  /** Keep the type of a saved account and offer only types that can be added independently. */
  render: function AccountForm({ group, index }) {
    const saved = useContext(SavedPlanContext);
    const row = `accounts[${index}]` as const;
    const original = saved?.accounts.find((account) => account.id === group.getFieldValue(row)?.id);
    return (
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <group.AppField
          name={`${row}.name`}
          validators={rowValidators(({ value }) =>
            value.trim() ? undefined : "Enter an account name.",
          )}
        >
          {(field) => <field.TextField label="Account name" maxLength={120} />}
        </group.AppField>
        <group.AppField
          name={`${row}.kind`}
          listeners={{
            onChange: ({ value }) => {
              group.setFieldValue(`${row}.provider`, "");
              if (value === "cash") {
                group.setFieldValue(`${row}.institution`, "");
                group.setFieldValue(`${row}.lastFour`, "");
              }
              if (value === "card") {
                group.setFieldValue(`${row}.balance`, "");
                group.setFieldValue(`${row}.balanceDate`, "");
              } else {
                group.setFieldValue(`${row}.closingDay`, "");
                group.setFieldValue(`${row}.dueDay`, "");
              }
              group.setFieldValue(`${row}.spending`, value === "chequing" || value === "cash");
            },
          }}
        >
          {(field) => (
            <field.SelectField label="Account type" disabled={!!original}>
              <option value="chequing">Chequing</option>
              <option value="cash">Cash</option>
              <option value="savings">Savings</option>
              {(!saved || original?.kind === "card") && <option value="card">Credit card</option>}
              <option value="other">Other</option>
            </field.SelectField>
          )}
        </group.AppField>
        <group.Subscribe selector={(state) => state.values.accounts[index]?.kind}>
          {(kind) =>
            kind &&
            kind !== "cash" && (
              <>
                <group.AppField name={`${row}.institution`}>
                  {(field) => <field.TextField label="Institution (optional)" maxLength={120} />}
                </group.AppField>
                {(kind === "chequing" || kind === "card") && (
                  <group.AppField name={`${row}.provider`}>
                    {(field) => (
                      <field.SelectField label="Import format">
                        <option value="">None</option>
                        {kind === "chequing" ? (
                          <option value="scotia-bank">Scotiabank Chequing</option>
                        ) : (
                          <>
                            <option value="scotia-visa">Scotiabank Visa</option>
                            <option value="bmo">BMO Mastercard</option>
                            <option value="rogers">Rogers Mastercard</option>
                          </>
                        )}
                      </field.SelectField>
                    )}
                  </group.AppField>
                )}
                <group.AppField
                  name={`${row}.lastFour`}
                  validators={{
                    ...rowValidators(({ value }) =>
                      endingError(value, group.getFieldValue(row).provider),
                    ),
                    onChangeListenTo: [`${row}.provider`],
                  }}
                >
                  {(field) => (
                    <group.Subscribe selector={(state) => state.values.accounts[index]?.provider}>
                      {(provider) => (
                        <field.TextField
                          label={provider ? "Last four digits" : "Last four digits (optional)"}
                          digitsOnly
                          maxLength={4}
                        />
                      )}
                    </group.Subscribe>
                  )}
                </group.AppField>
              </>
            )
          }
        </group.Subscribe>
        <group.Subscribe selector={(state) => state.values.accounts[index]?.kind}>
          {(kind) =>
            kind === "card" ? (
              <>
                <group.AppField name={`${row}.closingDay`} validators={rowValidators(cardDay)}>
                  {(field) => (
                    <field.TextField
                      label="Closing day (1–31, optional)"
                      digitsOnly
                      maxLength={2}
                    />
                  )}
                </group.AppField>
                <group.AppField name={`${row}.dueDay`} validators={rowValidators(cardDay)}>
                  {(field) => (
                    <field.TextField label="Due day (1–31, optional)" digitsOnly maxLength={2} />
                  )}
                </group.AppField>
              </>
            ) : (
              <>
                <div className="sm:col-span-2">
                  <group.AppField name={`${row}.spending`}>
                    {(field) => <field.CheckboxField label="Include in available cash" />}
                  </group.AppField>
                </div>
                <group.AppField
                  name={`${row}.balance`}
                  validators={{
                    ...rowValidators(({ value }) => balanceError(value, group.getFieldValue(row))),
                    onChangeListenTo: [`${row}.kind`, `${row}.spending`, `${row}.balanceDate`],
                  }}
                >
                  {(field) => (
                    <field.CadField
                      label="Opening balance"
                      allowOverdraft={kind !== "cash" || field.state.value.startsWith("-")}
                    />
                  )}
                </group.AppField>
                <group.AppField
                  name={`${row}.balanceDate`}
                  validators={{
                    ...rowValidators(({ value }) => dateError(value, group.getFieldValue(row))),
                    onChangeListenTo: [`${row}.kind`, `${row}.spending`, `${row}.balance`],
                  }}
                >
                  {(field) => (
                    <div className="space-y-1">
                      <field.DateField label="Balance date" maxLength={16} />
                      <p className="text-sm text-muted">
                        When was this balance accurate? Use today for a current balance or the date
                        shown on your statement.
                      </p>
                    </div>
                  )}
                </group.AppField>
              </>
            )
          }
        </group.Subscribe>
      </div>
    );
  },
});

/** Preserve account identity and its validation state across edits, moves and removals. */
export const AccountsFields = withFieldGroup({
  defaultValues: { accounts: [] as AccountDraft[] },
  render: ({ group }) => (
    <group.Field name="accounts" mode="array">
      {(accounts) => (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Give each account a distinct name so you can tell them apart, even if the last four
            digits match. Enter a dated balance for savings and any account included in available
            cash.
          </p>
          {accounts.state.value.map(({ id }, index) => (
            <fieldset key={id} className="min-w-0 space-y-3 rounded-xl border border-line p-4">
              <legend className="px-1 font-semibold">Account {index + 1}</legend>
              <AccountFields form={group} fields={{ accounts: "accounts" }} index={index} />
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={index === 0}
                  onClick={() => accounts.swapValues(index - 1, index)}
                >
                  Move up
                </Button>
                <AccountRemoval id={id} remove={() => void accounts.removeValue(index)} />
              </div>
            </fieldset>
          ))}
          <Button
            disabled={accounts.state.value.length >= accountLimit}
            onClick={() => accounts.pushValue(newAccount())}
          >
            Add account
          </Button>
        </div>
      )}
    </group.Field>
  ),
});
