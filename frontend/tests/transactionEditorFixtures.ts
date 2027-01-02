import type { TransactionPreview } from "../src/components/TransactionPreview";
import type { EditableTransaction } from "../src/components/transactionChange";

/** Supply a fictional purchase with a normalized match key. */
export function createEditableTransaction(
  overrides: Partial<EditableTransaction> = {},
): EditableTransaction {
  return {
    id: "purchase-1",
    date: "2026-03-12",
    account: "Blue card",
    description: "PINE  MARKET #7",
    normalizedDescription: "pine market #7",
    amount: 1250,
    merchant: "Pine Market",
    category: "Uncategorized",
    review_reason: "Uncertain category",
    source: "unknownPurchase",
    ...overrides,
  };
}

/** Supply spending totals in cents for a change spanning two periods. */
export function createTransactionPreview(
  overrides: Partial<TransactionPreview> = {},
): TransactionPreview {
  return {
    affected: 3,
    outsidePeriod: 1,
    protectedCount: 2,
    net: { before: 10000, after: 10000 },
    categories: [{ category: "Groceries", before: 2000, after: 4500 }],
    ...overrides,
  };
}
