import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import { useMutation } from "@tanstack/react-query";
import { useAppForm } from "../forms/form";
import { money } from "../utils";
import { CategoryInput } from "./CategoryInput";
import { Preview, type TransactionPreview } from "./TransactionPreview";
import {
  availableKinds,
  canMatchPurchase,
  categoryOptions,
  type EditableTransaction,
  fixedCategories,
  type TransactionChange,
  transactionChange,
} from "./transactionChange";
import { Alert, Button } from "./ui";

/** Queue callers supply Skip and advance after a successful save. */
export interface TransactionEditorProps {
  transaction: EditableTransaction;
  categories: string[];
  onPreview: (change: TransactionChange) => Promise<TransactionPreview>;
  onSave: (change: TransactionChange, preview: TransactionPreview) => Promise<void>;
  onClose: () => void;
  onSkip?: () => void;
}

/** Reset the entire draft and preview when the queue advances to another transaction. */
export function TransactionEditor(props: TransactionEditorProps) {
  return <Editor key={props.transaction.id} {...props} />;
}

/** Invalidate in-flight previews on every edit and save only the reviewed snapshot. */
function Editor({
  transaction,
  categories,
  onPreview,
  onSave,
  onClose,
  onSkip,
}: TransactionEditorProps) {
  const preview = useMutation({ mutationFn: (change: TransactionChange) => onPreview(change) });
  const save = useMutation({
    mutationFn: ({ change, result }: { change: TransactionChange; result: TransactionPreview }) =>
      onSave(change, result),
    onSettled: () => preview.reset(),
  });
  const saveLabel = onSkip ? "Save and next" : "Save";
  const options = categoryOptions(categories);
  const canMatch = canMatchPurchase(transaction);
  const unknown = transaction.source === "unknownPurchase";
  const kind = transaction.kind ?? (unknown && transaction.amount > 0 ? "expense" : "");
  const form = useAppForm({
    defaultValues: {
      kind,
      merchant: transaction.merchant,
      category: transaction.category.toLowerCase() === "uncategorized" ? "" : transaction.category,
      scope: unknown && canMatch && kind === "expense" ? "matching" : "single",
    },
    listeners: {
      onChange: () => {
        preview.reset();
        save.reset();
      },
    },
  });

  return (
    <Dialog open onClose={() => !save.isPending && onClose()} className="relative z-50">
      <div className="fixed inset-0 bg-ink/40" aria-hidden />
      <DialogPanel className="fixed inset-y-0 right-0 flex w-full max-w-lg flex-col bg-white shadow-xl">
        <div className="space-y-4 overflow-y-auto p-5 sm:p-6">
          <DialogTitle className="text-xl font-bold tracking-tight">
            {onSkip ? "Review transaction" : "Edit transaction"}
          </DialogTitle>
          <div className="space-y-1 wrap-anywhere">
            <p className="font-medium">{transaction.description}</p>
            <p className="text-sm text-muted">
              {transaction.date} · {transaction.account} · {money(transaction.amount)}
            </p>
          </div>
          {transaction.review_reason && <Alert>{transaction.review_reason}</Alert>}
          <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
            <form.AppField
              name="kind"
              listeners={{
                onChange: ({ value }) => {
                  if (value !== "expense") {
                    form.setFieldValue("scope", "single");
                  }
                },
              }}
            >
              {(field) => (
                <field.SelectField label="Type">
                  <option value="" disabled>
                    Choose a type
                  </option>
                  {availableKinds(transaction.amount).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </field.SelectField>
              )}
            </form.AppField>
            <form.AppField name="merchant">
              {(field) => <field.TextField label="Merchant" />}
            </form.AppField>
            <form.Subscribe selector={(state) => state.values.kind}>
              {(selected) =>
                selected in fixedCategories ? (
                  <p className="text-sm">Category · {fixedCategories[selected]}</p>
                ) : (
                  <form.Field name="category">
                    {(field) => (
                      <CategoryInput
                        options={options}
                        value={field.state.value}
                        onChange={field.handleChange}
                      />
                    )}
                  </form.Field>
                )
              }
            </form.Subscribe>
            <form.Subscribe selector={(state) => state.values.kind}>
              {(selected) =>
                canMatch && selected === "expense" ? (
                  <form.AppField name="scope">
                    {(field) => (
                      <div className="space-y-1">
                        <field.SelectField label="Apply to">
                          <option value="single">This transaction only</option>
                          <option value="matching">Matching purchases</option>
                        </field.SelectField>
                        {field.state.value === "matching" && (
                          <p className="text-sm text-muted wrap-anywhere">
                            Exact normalized description · {transaction.normalizedDescription}
                          </p>
                        )}
                      </div>
                    )}
                  </form.AppField>
                ) : (
                  <p className="text-sm text-muted">This transaction only</p>
                )
              }
            </form.Subscribe>
          </fieldset>
          <div aria-live="polite">
            {preview.data && <Preview preview={preview.data} />}
            {preview.isError && <Alert>Unable to preview changes. Try again.</Alert>}
            {save.isError && <Alert>Unable to save. Preview the changes again.</Alert>}
          </div>
        </div>
        <footer className="mt-auto flex flex-wrap gap-2 border-t border-line p-5">
          <Button disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          {onSkip && (
            <Button disabled={save.isPending} onClick={onSkip}>
              Skip
            </Button>
          )}
          <form.Subscribe selector={(state) => state.values}>
            {(values) => {
              const change = transactionChange(transaction, values, options);
              return (
                <Button
                  disabled={preview.isPending || save.isPending || !change}
                  onClick={() => {
                    if (change) {
                      save.reset();
                      preview.mutate(change);
                    }
                  }}
                >
                  {preview.isPending ? "Previewing…" : "Preview"}
                </Button>
              );
            }}
          </form.Subscribe>
          <Button
            primary
            disabled={!preview.data?.affected || save.isPending}
            onClick={() => {
              if (preview.data && preview.variables) {
                save.mutate({ change: preview.variables, result: preview.data });
              }
            }}
          >
            {save.isPending ? "Saving…" : saveLabel}
          </Button>
        </footer>
      </DialogPanel>
    </Dialog>
  );
}
