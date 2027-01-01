import type { ImportFile, ImportPreview, ImportResult } from "../api/generated";
import { Alert, Button, StatusBadge } from "../components/ui";
import { money } from "../utils";
import type { SelectedFile } from "./ImportFiles";

/** Show the matched bill for statements and source coverage for transaction files. */
function FileSummary({ file }: { file: ImportFile }) {
  if (file.status === "error") {
    return <Alert>{file.error || "Check this file before importing."}</Alert>;
  }
  return (
    <div className="space-y-1 text-sm text-muted">
      {file.statement ? (
        <>
          <p>
            {file.statement.card} · {money(file.statement.amount)} CAD
          </p>
          <p>Payment due {file.statement.due}</p>
        </>
      ) : (
        <p>
          {file.accounts.join(", ")} · {file.rows} source {file.rows === 1 ? "row" : "rows"}
        </p>
      )}
      {file.start && (
        <p>
          {file.explicit ? "Export range" : "Observed dates"} · {file.start}
          {file.end && file.end !== file.start && ` – ${file.end}`}
        </p>
      )}
      {file.status === "duplicate" && <StatusBadge status="Already imported" />}
    </div>
  );
}

/** Match files by position so two exports with the same filename can be removed separately. */
export function FileList({
  files,
  preview,
  disabled,
  remove,
}: {
  files: SelectedFile[];
  preview: ImportPreview | null;
  disabled: boolean;
  remove: (index: number) => void;
}) {
  return (
    <ul className="divide-y divide-line" aria-live="polite">
      {files.map(({ file, id }, index) => (
        <li key={id} className="flex items-start justify-between gap-2 py-3">
          <div className="min-w-0 space-y-1 wrap-anywhere">
            <p className="font-semibold">{preview?.files[index]?.name ?? file.name}</p>
            {preview && <FileSummary file={preview.files[index]} />}
          </div>
          <Button
            disabled={disabled}
            aria-label={`Remove ${file.name}`}
            onClick={() => remove(index)}
          >
            Remove
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Report processed files separately from the size of the current review queue. */
export function ImportResults({
  result,
  close,
  onReview,
}: {
  result: ImportResult;
  close: () => void;
  onReview: () => void;
}) {
  return (
    <>
      <dl className="space-y-2 text-sm" aria-live="polite">
        <div className="flex justify-between">
          <dt>CSV files imported</dt>
          <dd>{result.imported}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Statements processed</dt>
          <dd>{result.statements ?? 0}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Files skipped</dt>
          <dd>{result.skipped}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Transactions to review</dt>
          <dd>{result.review}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={close}>Done</Button>
        <Button primary onClick={onReview}>
          Review transactions
        </Button>
      </div>
    </>
  );
}
