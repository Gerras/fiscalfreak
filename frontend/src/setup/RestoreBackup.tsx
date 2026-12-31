import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { restoreOnboardingBackup } from "../api/generated";
import { Brand } from "../components/Brand";
import { Alert, Button, inputClass } from "../components/ui";
import { useAppForm } from "../forms/form";

const maxArchiveBytes = 1024 ** 3;

/** Keep backup contents and credentials outside the draft and query cache. */
export function RestoreBackup({ onBack }: { onBack: () => void }) {
  const client = useQueryClient();
  const password = useRef<HTMLInputElement>(null);
  const fileId = useId();
  const passwordId = useId();
  const [error, setError] = useState("");
  const form = useAppForm({
    defaultValues: { backup: null as File | null },
    onSubmit: async ({ value }) => {
      const backup = value.backup;
      if (!backup?.name.toLowerCase().endsWith(".hfb") || backup.size === 0) {
        setError("Choose an encrypted .hfb backup.");
        return;
      }
      if (backup.size > maxArchiveBytes) {
        setError("Choose a backup of 1 GiB or less.");
        return;
      }
      const input = password.current;
      if (!input?.value) {
        setError("Enter the backup passphrase.");
        return;
      }
      const passphrase = input.value;
      input.value = "";
      setError("");
      const failure = "Could not restore the backup. Check the local files and try again.";
      try {
        const { response, error } = await restoreOnboardingBackup({ body: { backup, passphrase } });
        if (response?.status !== 204) {
          setError(
            error && "detail" in error && typeof error.detail === "string" ? error.detail : failure,
          );
          return;
        }
        // Reopen the restored household, including any setup draft saved in the archive.
        await client.resetQueries();
      } catch {
        setError(failure);
      }
    },
  });

  return (
    <main className="mx-auto max-w-[1100px] space-y-6 px-3 py-5 sm:px-8">
      <Brand />
      <form
        noValidate
        className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-line bg-white p-6 shadow-xs sm:p-12"
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <h2 className="text-2xl font-bold tracking-tight">Restore backup</h2>
        <p className="text-muted">
          Choose the encrypted backup from your other computer and enter its passphrase.
        </p>
        {error && <Alert>{error}</Alert>}
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(busy) => (
            <fieldset disabled={busy} className="grid min-w-0 gap-4">
              <form.Field name="backup">
                {(field) => (
                  <div className="grid min-w-0 gap-1">
                    <label htmlFor={fileId} className="text-sm font-medium">
                      Backup file (.hfb)
                    </label>
                    <input
                      id={fileId}
                      type="file"
                      className={inputClass}
                      accept=".hfb"
                      required
                      onChange={(event) =>
                        field.handleChange(event.currentTarget.files?.[0] ?? null)
                      }
                    />
                  </div>
                )}
              </form.Field>
              <div className="grid gap-1">
                <label htmlFor={passwordId} className="text-sm font-medium">
                  Backup passphrase
                </label>
                <input
                  id={passwordId}
                  className={inputClass}
                  type="password"
                  ref={password}
                  autoComplete="off"
                  required
                />
              </div>
              <div className="flex justify-between gap-2">
                <Button onClick={onBack}>Back</Button>
                <Button primary type="submit">
                  {busy ? "Restoring…" : "Restore backup"}
                </Button>
              </div>
            </fieldset>
          )}
        </form.Subscribe>
      </form>
    </main>
  );
}
