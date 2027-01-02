import { act, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import {
  TransactionEditor,
  type TransactionEditorProps,
} from "../src/components/TransactionEditor";
import { renderPage } from "./render";
import { createEditableTransaction, createTransactionPreview } from "./transactionEditorFixtures";

/** Mount an isolated panel with callback spies and a fresh query cache. */
function open(overrides: Partial<TransactionEditorProps> = {}) {
  const props = {
    transaction: createEditableTransaction(),
    categories: ["Groceries", "Books"],
    onPreview: vi.fn(async () => createTransactionPreview()),
    onSave: vi.fn(async () => {}),
    onClose: vi.fn(),
    ...overrides,
  };
  const { user, rerender } = renderPage("/", <TransactionEditor {...props} />);
  return { user, rerender, props };
}

/** Find a footer action by its exact accessible name. */
function button(name: string) {
  return screen.getByRole("button", { name });
}

test("a purchase previews exact matches and saves the same reviewed change", async () => {
  const { user, props } = open({ onSkip: vi.fn() });
  const panel = screen.getByRole("dialog", { name: "Review transaction" });
  expect(panel).toHaveTextContent("PINE MARKET #7");
  expect(panel).toHaveTextContent("2026-03-12 · Blue card · $12.50");
  expect(panel).toHaveTextContent("Uncertain category");
  expect(screen.getByLabelText("Apply to")).toHaveValue("matching");
  const category = screen.getByLabelText("Category");
  expect(button("Preview")).toBeDisabled();
  expect(screen.queryByRole("option", { name: "Refund" })).toBeNull();
  await user.clear(category);
  await user.type(category, " groceries ");
  expect(button("Save and next")).toBeDisabled();
  await user.click(button("Preview"));
  const result = await screen.findByRole("region", { name: "Preview" });
  expect(result).toHaveTextContent("3 affected · 1 outside this period");
  expect(result).toHaveTextContent("2 protected transactions excluded");
  expect(within(result).getByRole("row", { name: /Net spending/ })).toHaveTextContent("$100.00");
  expect(within(result).getByRole("row", { name: /Groceries/ })).toHaveTextContent("$20.00$45.00");
  const change = {
    id: "purchase-1",
    kind: "expense",
    merchant: "Pine Market",
    category: "Groceries",
    scope: "matching",
    normalizedDescription: "pine market #7",
  };
  expect(props.onPreview).toHaveBeenCalledWith(change);
  expect(props.onSave).not.toHaveBeenCalled();
  await user.click(button("Save and next"));
  expect(props.onSave).toHaveBeenCalledWith(change, createTransactionPreview());
});

test("a correction starts single and changing scope invalidates its preview", async () => {
  const { user, props } = open({
    transaction: createEditableTransaction({ source: "correction", kind: "expense" }),
    categories: [],
  });
  const scope = screen.getByLabelText("Apply to");
  expect(scope).toHaveValue("single");
  const category = screen.getByLabelText("Category");
  expect(category).toHaveAccessibleName("Category");
  expect(
    document.getElementById(category.getAttribute("list") ?? "")?.querySelector("option"),
  ).toHaveValue("Groceries");
  await user.clear(category);
  await user.type(category, "Garden supplies");
  await user.click(button("Preview"));
  await screen.findByRole("region", { name: "Preview" });
  expect(props.onPreview).toHaveBeenCalledWith({
    id: "purchase-1",
    kind: "expense",
    merchant: "Pine Market",
    category: "Garden supplies",
    scope: "single",
  });
  await user.selectOptions(scope, "matching");
  expect(button("Save")).toBeDisabled();
  expect(screen.queryByRole("region", { name: "Preview" })).toBeNull();
  await user.click(button("Cancel"));
  expect(props.onClose).toHaveBeenCalledOnce();
  expect(props.onSave).not.toHaveBeenCalled();
});

test("a late preview cannot authorize saving a different merchant", async () => {
  let resolve!: (result: ReturnType<typeof createTransactionPreview>) => void;
  const pending = new Promise<ReturnType<typeof createTransactionPreview>>((done) => {
    resolve = done;
  });
  const { user, props } = open({
    onPreview: vi.fn(() => pending),
    transaction: createEditableTransaction({ category: "Books" }),
  });
  await user.click(button("Preview"));
  await user.type(screen.getByLabelText("Merchant"), " West");
  await act(async () => resolve(createTransactionPreview()));
  expect(button("Save")).toBeDisabled();
  expect(screen.queryByRole("region", { name: "Preview" })).toBeNull();
  expect(props.onSave).not.toHaveBeenCalled();
});

test("a card payment replaces a matching purchase with a single transfer", async () => {
  const { user, props } = open();
  await user.selectOptions(screen.getByLabelText("Type"), "Transfer or card payment");
  expect(screen.queryByLabelText("Apply to")).toBeNull();
  await user.click(button("Preview"));
  expect(props.onPreview).toHaveBeenCalledWith({
    id: "purchase-1",
    kind: "transfer",
    category: "Transfers",
    merchant: "Pine Market",
    scope: "single",
  });
});

test.each(["expense", "refund"] as const)("a zero %s stays single", async (kind) => {
  const { user, props } = open({
    transaction: createEditableTransaction({
      amount: 0,
      source: "correction",
      kind,
      category: "Books",
    }),
  });
  expect(screen.getByLabelText("Type")).toHaveValue(kind);
  expect(screen.queryByLabelText("Apply to")).toBeNull();
  await user.type(screen.getByLabelText("Merchant"), " West");
  await user.click(button("Preview"));
  expect(props.onPreview).toHaveBeenCalledWith(
    expect.objectContaining({ kind, merchant: "Pine Market West", scope: "single" }),
  );
});

test("a credit offers refund, income and reward with single scope", async () => {
  const { user, props } = open({
    transaction: createEditableTransaction({ amount: -850, source: "other" }),
  });
  expect(screen.queryByRole("option", { name: "Expense" })).toBeNull();
  expect(screen.getByRole("option", { name: "Refund" })).toBeVisible();
  expect(screen.getByRole("option", { name: "Income" })).toBeVisible();
  await user.selectOptions(screen.getByLabelText("Type"), "Reward");
  await user.click(button("Preview"));
  expect(props.onPreview).toHaveBeenCalledWith({
    id: "purchase-1",
    kind: "reward",
    category: "Rewards",
    merchant: "Pine Market",
    scope: "single",
  });
});

test("a withdrawal stays single and Skip leaves it unresolved", async () => {
  const onSkip = vi.fn();
  const { user, props } = open({
    transaction: createEditableTransaction({ source: "withdrawal" }),
    onSkip,
  });
  expect(button("Preview")).toBeDisabled();
  await user.selectOptions(screen.getByLabelText("Type"), "Expense");
  expect(screen.queryByLabelText("Apply to")).toBeNull();
  await user.click(button("Skip"));
  expect(onSkip).toHaveBeenCalledOnce();
  expect(props.onSave).not.toHaveBeenCalled();
});

test("a rejected save requires a fresh preview before retrying", async () => {
  const { user } = open({
    transaction: createEditableTransaction({ category: "Books" }),
    onSave: vi.fn().mockRejectedValueOnce(new Error("Stale preview")),
  });
  await user.click(button("Preview"));
  await screen.findByRole("region", { name: "Preview" });
  await user.click(button("Save"));
  expect(await screen.findByText(/Unable to save/)).toBeVisible();
  expect(button("Save")).toBeDisabled();
  await user.click(button("Preview"));
  await screen.findByRole("region", { name: "Preview" });
  expect(button("Save")).toBeEnabled();
});

test("the dialog takes keyboard focus and Escape cancels the draft", async () => {
  const { user, props } = open();
  const dialog = screen.getByRole("dialog");
  await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
  await user.tab();
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
  await user.keyboard("{Escape}");
  expect(props.onClose).toHaveBeenCalledOnce();
  expect(props.onSave).not.toHaveBeenCalled();
});
