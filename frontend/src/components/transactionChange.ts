import type { ReviewItem, SpendingTransaction } from "../api/generated";

export const kinds = {
  expense: "Expense",
  refund: "Refund",
  transfer: "Transfer or card payment",
  income: "Income",
  reward: "Reward",
};

export const fixedCategories: Record<string, string> = {
  transfer: "Transfers",
  income: "Income",
  reward: "Rewards",
};

/** The caller supplies the authoritative match key and reason for opening the editor. */
export interface EditableTransaction
  extends Pick<SpendingTransaction, "id" | "date" | "description" | "amount" | "account"> {
  normalizedDescription: string;
  review_reason?: ReviewItem["review_reason"];
  source: "unknownPurchase" | "withdrawal" | "correction" | "other";
  kind?: keyof typeof kinds;
  merchant: string;
  category: string;
}

/** A matching edit uses only the exact normalized description, never a pattern. */
export interface TransactionChange {
  id: string;
  kind: keyof typeof kinds;
  merchant: string;
  category: string;
  scope: "single" | "matching";
  normalizedDescription?: string;
}

const starters = [
  "Groceries",
  "Restaurants",
  "Transportation",
  "Housing",
  "Utilities",
  "Subscriptions",
  "Other",
];

/** Respect the imported direction and retain the existing type for zero amounts. */
export function availableKinds({ amount, kind: current }: EditableTransaction) {
  return Object.entries(kinds).filter(([kind]) => {
    if (kind === "transfer" || (amount === 0 && kind === current)) {
      return true;
    }
    return kind === "expense" ? amount > 0 : amount < 0;
  });
}

/** Offer common spending categories while preserving the household's spelling. */
export function categoryOptions(categories: string[]) {
  const options = new Map<string, string>();
  for (const name of [...categories, ...starters]) {
    const key = name.trim().toLowerCase();
    if (key && key !== "uncategorized" && !options.has(key)) {
      options.set(key, name.trim());
    }
  }
  return options;
}

/** Only positive purchases can match other transactions. Corrections require explicit opt-in. */
export function canMatchPurchase(transaction: EditableTransaction) {
  return (
    transaction.amount > 0 &&
    !!transaction.normalizedDescription.trim() &&
    (transaction.source === "unknownPurchase" ||
      (transaction.source === "correction" && transaction.kind === "expense"))
  );
}

/** Resolve the draft to the exact change the caller will preview and save. */
export function transactionChange(
  transaction: EditableTransaction,
  values: { kind: string; merchant: string; category: string; scope: string },
  options: Map<string, string>,
): TransactionChange | undefined {
  const merchant = values.merchant.trim();
  const name = values.category.trim();
  const category = fixedCategories[values.kind] ?? options.get(name.toLowerCase()) ?? name;
  if (
    !availableKinds(transaction).some(([kind]) => kind === values.kind) ||
    !merchant ||
    !category ||
    category.toLowerCase() === "uncategorized"
  ) {
    return;
  }
  const matching =
    values.scope === "matching" && values.kind === "expense" && canMatchPurchase(transaction);
  return {
    id: transaction.id,
    kind: values.kind as keyof typeof kinds,
    merchant,
    category,
    scope: matching ? "matching" : "single",
    ...(matching && { normalizedDescription: transaction.normalizedDescription }),
  };
}
