import type { AccountDraft } from "../api/generated";
import { Button } from "../components/ui";
import { cadToCents, requiredCad, requiredDate, rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";

const accountLimit = 100;
const maxAmountCents = 10 ** 12;

/** Start a new account with its own identity, even if another has the same ending. */
function newAccount(): AccountDraft {
  return {
    id: crypto.randomUUID(),
    name: "",
    kind: "chequing",
    institution: "",
    lastFour: "",
    spending: true,
    balance: "",
    balanceDate: "",
    closingDay: "",
    dueDay: "",
  };
}

/** Accept unknown card dates or an explicit day of the month. */
function cardDay({ value }: { value: string }) {
  if (value && !/^(?:0?[1-9]|[12]\d|3[01])$/.test(value)) {
    return "Enter a day from 1 to 31.";
  }
}

/** Require a dated balance for spending cash or whenever either value is supplied. */
function balanceError(value: string, account: AccountDraft) {
  if (account.kind === "savings" || account.spending || value || account.balanceDate) {
    const balance = cadToCents(value);
    if (balance != null && Math.abs(balance) > maxAmountCents) {
      return "Enter a balance within $10,000,000,000.";
    }
    return requiredCad({ value });
  }
}

/** Keep a date attached to each reported opening balance. */
function dateError(value: string, account: AccountDraft) {
  if (account.kind === "savings" || account.spending || value || account.balance) {
    return requiredDate({ value });
  }
}

/** Recheck all account fields when the account page is no longer mounted. */
export function validateAccounts(accounts: AccountDraft[]) {
  if (!accounts.some((account) => account.spending && account.kind !== "card")) {
    return "Include at least one account in available cash.";
  }
  for (const [index, account] of accounts.entries()) {
    const label = `Account ${index + 1}.`;
    if (!account.name.trim() || (account.lastFour && account.lastFour.length !== 4)) {
      return `${label} Check the name and last four digits.`;
    }
    if (account.kind === "cash" && (account.institution || account.lastFour)) {
      return `${label} Clear the institution and last four digits.`;
    }
    if (account.kind === "card") {
      if (
        account.spending ||
        account.balance ||
        account.balanceDate ||
        cardDay({ value: account.dueDay }) ||
        cardDay({ value: account.closingDay })
      ) {
        return `${label} Check the card details.`;
      }
    } else if (
      account.dueDay ||
      account.closingDay ||
      balanceError(account.balance, account) ||
      dateError(account.balanceDate, account)
    ) {
      return `${label} Check the balance and date.`;
    }
  }
}

/** Edit one account and clear answers that no longer apply after a change of type. */
const AccountFields = withFieldGroup({
  defaultValues: { accounts: [] as AccountDraft[] },
  props: { index: 0 },
  render: ({ group, index }) => {
    const row = `accounts[${index}]` as const;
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
            <field.SelectField label="Account type">
              <option value="chequing">Chequing</option>
              <option value="cash">Cash</option>
              <option value="savings">Savings</option>
              <option value="card">Credit card</option>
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
                <group.AppField
                  name={`${row}.lastFour`}
                  validators={rowValidators(({ value }) =>
                    value && value.length !== 4
                      ? "Enter all four digits or leave this blank."
                      : undefined,
                  )}
                >
                  {(field) => (
                    <field.TextField label="Last four digits (optional)" digitsOnly maxLength={4} />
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
                  {(field) => <field.TextField label="Closing day (optional)" maxLength={8} />}
                </group.AppField>
                <group.AppField name={`${row}.dueDay`} validators={rowValidators(cardDay)}>
                  {(field) => <field.TextField label="Due day (optional)" maxLength={8} />}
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
                  {(field) => <field.BalanceField allowOverdraft={kind !== "cash"} />}
                </group.AppField>
                <group.AppField
                  name={`${row}.balanceDate`}
                  validators={{
                    ...rowValidators(({ value }) => dateError(value, group.getFieldValue(row))),
                    onChangeListenTo: [`${row}.kind`, `${row}.spending`, `${row}.balance`],
                  }}
                >
                  {(field) => <field.DateField label="Balance date" maxLength={16} />}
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
            Institution and last four digits help match Scotiabank, BMO and Rogers CSV files. Add a
            balance and date for each savings account and each account you include in available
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
                <Button onClick={() => void accounts.removeValue(index)}>Remove</Button>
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
