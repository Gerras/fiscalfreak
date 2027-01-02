import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  commitImports,
  type ImportPreview,
  type ImportResult,
  previewImports,
} from "../api/generated";
import {
  getDashboardQueryKey,
  getMonthlyQueryKey,
  getReviewQueryKey,
} from "../api/generated/@tanstack/react-query.gen";
import { Alert, Button } from "../components/ui";
import { useAppForm } from "../forms/form";
import { FilePicker } from "./FilePicker";
import { FileList, ImportResults } from "./ImportSummary";

/** Keep duplicate filenames independently removable throughout the preview. */
export interface SelectedFile {
  id: string;
  file: File;
}

/** Count only new files and block the whole batch until all errors are removed. */
function readyCount(preview: ImportPreview | null) {
  if (!preview || preview.files.some((file) => file.status === "error")) {
    return 0;
  }
  return preview.files.filter((file) => file.status === "ready").length;
}

/** Mount a fresh selection each time the dashboard opens the import dialog. */
export function ImportFiles({ onReview }: { onReview: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button primary onClick={() => setOpen(true)}>
        <Upload size={16} aria-hidden />
        Import files
      </Button>
      {open && <ImportDialog close={() => setOpen(false)} onReview={onReview} />}
    </>
  );
}

/** Hold the selected bytes in memory and confirm only the latest server preview. */
function ImportDialog({ close, onReview }: { close: () => void; onReview: () => void }) {
  const client = useQueryClient();
  const request = useRef<AbortController>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<ImportResult>();
  const form = useAppForm({
    defaultValues: { files: [] as SelectedFile[], preview: null as ImportPreview | null },
    validators: {
      onSubmit: ({ value }) =>
        readyCount(value.preview) ? undefined : "Check the selected files.",
    },
    onSubmit: async ({ value: { files, preview } }) => {
      if (!preview || result) {
        return;
      }
      setError("");
      const { data, error, response } = await commitImports({
        body: { files: files.map(({ file }) => file), token: preview.token },
      });
      if (response?.status === 409) {
        await check(files, "The preview changed. Review the files and confirm again.");
        return;
      }
      if (!data) {
        setError(error?.detail || "Could not confirm the import. Try again.");
        return;
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: getDashboardQueryKey() }),
        client.invalidateQueries({ queryKey: getMonthlyQueryKey() }),
        client.invalidateQueries({ queryKey: getReviewQueryKey() }),
        client.invalidateQueries({ queryKey: [{ _id: "getSpendingSummary" }] }),
        client.invalidateQueries({ queryKey: [{ _id: "getTransactions" }] }),
      ]);
      form.reset();
      setResult(data);
    },
  });

  useEffect(() => () => request.current?.abort(), []);

  /** Invalidate the old token immediately and ignore superseded responses. */
  async function check(files: SelectedFile[], notice = "") {
    request.current?.abort();
    form.setFieldValue("preview", null);
    form.setFieldValue("files", files);
    setError("");
    if (files.length === 0) {
      return;
    }
    request.current = new AbortController();
    const { signal } = request.current;
    const { data, error } = await previewImports({
      body: { files: files.map(({ file }) => file) },
      signal,
    });
    if (signal.aborted) {
      return;
    }
    if (!data) {
      setError(error?.detail || "Could not check the selected files. Try again.");
      return;
    }
    form.setFieldValue("preview", data);
    setError(notice);
  }

  return (
    <form.Subscribe selector={(state) => [state.values, state.isSubmitting] as const}>
      {([{ files, preview }, busy]) => {
        const count = readyCount(preview);
        const submit = count ? `Import ${count} file${count === 1 ? "" : "s"}` : "Import";
        /** Send dropped and browsed files through the same batch preview. */
        function addFiles(selected: File[]) {
          if (busy || result || selected.length === 0) {
            return;
          }
          const next = selected.map((file) => ({ file, id: crypto.randomUUID() }));
          void check([...files, ...next]);
        }

        return (
          <Dialog
            open
            onDragOver={(event) => {
              event.preventDefault();
              const allowed = !busy && !result && event.dataTransfer.types.includes("Files");
              event.dataTransfer.dropEffect = allowed ? "copy" : "none";
              setDragging(allowed);
            }}
            onDragLeave={(event) => {
              const next = event.relatedTarget;
              if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
                setDragging(false);
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              addFiles(Array.from(event.dataTransfer.files));
            }}
            onClose={() => {
              if (!busy) {
                close();
              }
            }}
            className="relative z-50"
          >
            <div className="fixed inset-0 bg-ink/40" aria-hidden />
            <div className="fixed inset-0 flex items-center justify-center p-3">
              <DialogPanel className="max-h-full w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6">
                <DialogTitle className="text-xl font-bold tracking-tight">
                  {result ? "Import complete" : "Import files"}
                </DialogTitle>
                {result ? (
                  <ImportResults
                    result={result}
                    close={close}
                    onReview={() => {
                      close();
                      onReview();
                    }}
                  />
                ) : (
                  <form
                    className="space-y-4"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!busy && count) {
                        void form.handleSubmit();
                      }
                    }}
                  >
                    <FilePicker
                      empty={files.length === 0}
                      disabled={busy}
                      dragging={dragging}
                      add={addFiles}
                    />
                    {error && <Alert>{error}</Alert>}
                    {files.length > 0 && !preview && !error && (
                      <p role="status" className="text-sm text-muted">
                        Checking files…
                      </p>
                    )}
                    <FileList
                      files={files}
                      preview={preview}
                      disabled={busy}
                      remove={(index) => void check(files.filter((_, i) => i !== index))}
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button disabled={busy} onClick={close}>
                        Cancel
                      </Button>
                      {error && !preview && (
                        <Button onClick={() => void check(files)}>Retry preview</Button>
                      )}
                      <Button primary type="submit" disabled={busy || !count}>
                        {busy ? "Importing…" : submit}
                      </Button>
                    </div>
                  </form>
                )}
              </DialogPanel>
            </div>
          </Dialog>
        );
      }}
    </form.Subscribe>
  );
}
