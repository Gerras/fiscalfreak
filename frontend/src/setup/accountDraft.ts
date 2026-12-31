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
    provider: "",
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

/** Require an ending only when an import format has been selected. */
export function endingError(value: string, provider: AccountDraft["provider"]) {
  if (provider && value.length !== 4) {
    return "Enter the last four digits for the import format.";
  }
  if (value && value.length !== 4) {
    return "Enter all four digits or leave this blank.";
  }
}

/** Recheck all account fields when the account page is no longer mounted. */
export function validateAccounts(accounts: AccountDraft[]) {
  if (!accounts.some((account) => account.spending && account.kind !== "card")) {
    return "Include at least one account in available cash.";
  }
  for (const [index, account] of accounts.entries()) {
    const label = `Account ${index + 1}.`;
    if (!account.name.trim() || endingError(account.lastFour, account.provider)) {
      return `${label} Check the name and last four digits.`;
    }
    if (
      account.provider &&
      accounts.some(
        (other) =>
          other !== account &&
          other.provider === account.provider &&
          other.lastFour === account.lastFour,
      )
    ) {
      return `${label} Use a different import format or last four digits.`;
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
