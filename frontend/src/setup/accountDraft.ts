import type { AccountDraft } from "../api/generated";
import { cadToCents, requiredCad, requiredDate } from "../forms/drafts";

const maxAmountCents = 10 ** 12;

/** Start a new account with its own identity, even if another has the same ending. */
export function newAccount(): AccountDraft {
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
export function cardDay({ value }: { value: string }) {
  if (value && !/^(?:0?[1-9]|[12]\d|3[01])$/.test(value)) {
    return "Enter a day from 1 to 31.";
  }
}

/** Require a dated balance for spending cash or whenever either value is supplied. */
export function balanceError(value: string, account: AccountDraft) {
  if (account.kind === "savings" || account.spending || value || account.balanceDate) {
    const balance = cadToCents(value);
    if (balance != null && Math.abs(balance) > maxAmountCents) {
      return "Enter a balance within $10,000,000,000.";
    }
    return requiredCad({ value });
  }
}

/** Keep a date attached to each reported opening balance. */
export function dateError(value: string, account: AccountDraft) {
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
