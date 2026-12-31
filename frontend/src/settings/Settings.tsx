import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { type SettingsPlan, type SettingsUpdate, saveSettingsPlan } from "../api/generated";
import {
  getDashboardQueryKey,
  getMonthlyQueryKey,
  getSettingsPlanOptions,
  getSettingsPlanQueryKey,
} from "../api/generated/@tanstack/react-query.gen";
import { Alert, Button, Card } from "../components/ui";
import { cadToCents } from "../forms/drafts";
import { money, monthLabel } from "../utils";

const SectionEditor = lazy(() => import("./SectionEditor"));

const titles = {
  household: "Household",
  accounts: "Accounts",
  income: "Income",
  bills: "Bills and obligations",
  services: "Recurring expenses",
  savings: "Savings and reserve",
};

/** Pair each editor with the revision the user actually opened. */
interface Editing {
  section: SettingsUpdate["edit"]["section"];
  saved: SettingsPlan;
}

/** Distinguish stale revisions from a failed save that can be retried. */
class SettingsError extends Error {
  constructor(
    message: string,
    readonly conflict: boolean,
  ) {
    super(message);
  }
}

/** Preserve the HTTP conflict status even when the server changes its wording. */
async function saveSection(body: SettingsUpdate) {
  const { data, error, response } = await saveSettingsPlan({ body });
  if (!data) {
    throw new SettingsError(
      error?.detail || "Could not save changes. Try again.",
      response?.status === 409,
    );
  }
  return data;
}

/** Label each count with the kind of record it represents. */
function countRows(count: number, label: string) {
  return `${count} ${label}${count === 1 ? "" : "s"}`;
}

/** Summarize the saved defaults without mounting the form controls. */
function summaries({
  household,
  accounts,
  income,
  bills,
  services,
  savings,
}: SettingsPlan["plan"]) {
  return {
    household: household.firstMonth
      ? `${household.name} · ${monthLabel(household.firstMonth)}`
      : household.name,
    accounts: countRows(accounts.length, "account"),
    income: countRows(income?.rows?.length ?? 0, "income source"),
    bills: countRows(bills?.rows?.length ?? 0, "bill"),
    services: countRows(services?.rows?.length ?? 0, "service"),
    savings: `Cash reserve ${money(cadToCents(savings?.reserve ?? ""))}`,
  };
}

/** Load settings on demand and keep an open editor independent of background refreshes. */
export function Settings({ active }: { active: boolean }) {
  const client = useQueryClient();
  const query = useQuery({ ...getSettingsPlanOptions(), enabled: active, retry: false });
  const [editing, setEditing] = useState<Editing>();
  const [status, setStatus] = useState("");
  const [reloading, setReloading] = useState(false);
  const save = useMutation({
    mutationFn: saveSection,
    onSuccess: async (saved, { edit }) => {
      await client.cancelQueries({ queryKey: getSettingsPlanQueryKey() });
      client.setQueryData(getSettingsPlanQueryKey(), saved);
      setEditing(undefined);
      setStatus(`${titles[edit.section]} saved.`);
      void client.invalidateQueries({ queryKey: getDashboardQueryKey() });
      void client.invalidateQueries({ queryKey: getMonthlyQueryKey() });
    },
  });

  /** Discard an outdated edit only after its replacement has loaded successfully. */
  async function reload() {
    setReloading(true);
    const latest = await query.refetch();
    if (latest.isSuccess) {
      setEditing(undefined);
      save.reset();
    }
    setReloading(false);
  }

  if (editing) {
    const conflict =
      (save.error instanceof SettingsError && save.error.conflict) ||
      query.data?.revision !== editing.saved.revision;
    const reason = query.data?.readOnlyReason;
    return (
      <Card title={titles[editing.section]}>
        {save.error && <Alert>{save.error.message} Your edits are still here.</Alert>}
        {reason && <Alert>{reason}</Alert>}
        {query.isError && (
          <Alert>Could not load the latest settings. Your edits are still here.</Alert>
        )}
        {(conflict || reason) && (
          <div className="my-4 space-y-2">
            {!save.error && !reason && <Alert>Another tab changed this plan.</Alert>}
            <Button disabled={reloading} onClick={() => void reload()}>
              Discard edits and reload latest
            </Button>
          </div>
        )}
        <Suspense fallback={<p role="status">Loading editor…</p>}>
          <SectionEditor
            section={editing.section}
            saved={editing.saved}
            busy={save.isPending || reloading}
            blocked={!!conflict || !!reason}
            onSave={save.mutate}
            onCancel={() => {
              setEditing(undefined);
              if (conflict || reason) {
                void query.refetch();
              }
            }}
          />
        </Suspense>
      </Card>
    );
  }
  if (query.isPending) {
    return <p role="status">Loading settings…</p>;
  }
  if (!query.data || query.isError) {
    return (
      <Card title="Settings">
        <Alert>Could not load settings. Check the local database and try again.</Alert>
        <Button className="mt-3" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </Card>
    );
  }
  const saved = query.data;
  const details = saved.readOnlyReason ? null : summaries(saved.plan);
  return (
    <Card title="Settings">
      {status && (
        <p role="status" className="mb-3 text-brand">
          {status}
        </p>
      )}
      {saved.readOnlyReason ? (
        <Alert>{saved.readOnlyReason}</Alert>
      ) : (
        <p className="mb-3 text-sm text-muted">
          Changes made in Monthly still apply to those months.
        </p>
      )}
      <div className="divide-y divide-line">
        {(Object.keys(titles) as Editing["section"][]).map((section) => (
          <div key={section} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <h3 className="font-medium">{titles[section]}</h3>
              {details && <p className="text-sm text-muted wrap-anywhere">{details[section]}</p>}
            </div>
            <Button
              aria-label={`Edit ${titles[section]}`}
              disabled={!!saved.readOnlyReason || query.isFetching}
              onClick={() => {
                setStatus("");
                save.reset();
                setEditing({ section, saved });
              }}
            >
              Edit
            </Button>
          </div>
        ))}
      </div>
    </Card>
  );
}
