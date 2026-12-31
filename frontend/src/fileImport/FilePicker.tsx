import { Upload } from "lucide-react";

/** Let the system picker append CSVs and statement PDFs to the same batch. */
export function FilePicker({
  empty,
  disabled,
  add,
}: {
  empty: boolean;
  disabled: boolean;
  add: (files: File[]) => void;
}) {
  return (
    <>
      {empty && (
        <p className="text-sm text-muted">
          Choose CSV exports from Scotiabank Chequing or Visa, BMO Mastercard or Rogers Mastercard,
          or a canonical CSV with saved account IDs. You can also add statement PDFs for Scotiabank
          Visa, BMO Mastercard and Rogers Mastercard.
        </p>
      )}
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-semibold text-brand focus-within:outline-2 has-disabled:opacity-50">
        <Upload size={16} aria-hidden />
        {empty ? "Browse files" : "Add files"}
        <input
          type="file"
          data-autofocus
          accept=".csv,.pdf"
          multiple
          disabled={disabled}
          className="sr-only"
          onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (selected.length > 0) {
              add(selected);
            }
          }}
        />
      </label>
    </>
  );
}
