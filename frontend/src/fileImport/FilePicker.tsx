import { Upload } from "lucide-react";

/** Show the drop target and retain the keyboard-accessible system picker. */
export function FilePicker({
  empty,
  disabled,
  dragging,
  add,
}: {
  empty: boolean;
  disabled: boolean;
  dragging: boolean;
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
      <div
        className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-5 text-center ${dragging && !disabled ? "border-brand bg-emerald-50" : "border-line bg-paper"}`}
      >
        <p className="text-sm font-semibold">
          {disabled ? "Importing files…" : "Drag and drop CSV or PDF files here"}
        </p>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-brand focus-within:outline-2 has-disabled:opacity-50">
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
      </div>
    </>
  );
}
