import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { SavingsData, SavingsPlan } from "../api/generated";
import {
  getSavingsOptions,
  getSavingsQueryKey,
  saveSavingsMutation,
} from "../api/generated/@tanstack/react-query.gen";
import { SaveBar } from "../components/SaveBar";
import { Alert, Button, Card, CurrencyInput, inputClass } from "../components/ui";
import { money, saveError } from "../utils";

type Group = keyof SavingsPlan;
type Entry = { id: number; name: string; amount: number | null };
type Draft = Record<Group, Entry[]>;

function draftOf(plan: SavingsPlan): Draft {
  const rows = (group: Group) => plan[group].map((entry, id) => ({ ...entry, id }));
  return { accounts: rows("accounts"), allocations: rows("allocations") };
}

function sum(entries: Entry[]) {
  if (entries.some((entry) => entry.amount == null)) {
    return null;
  }
  return entries.reduce((total, entry) => total + (entry.amount ?? 0), 0);
}

export function Savings() {
  const { data, isPending } = useQuery(getSavingsOptions());
  if (isPending) {
    return <p role="status">Loading savings…</p>;
  }
  if (!data) {
    return <Alert>Could not load savings. Refresh to try again.</Alert>;
  }
  return <SavingsEditor saved={data} />;
}

function SavingsEditor({ saved }: { saved: SavingsData }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => draftOf(saved.plan));
  const nextId = useRef(-1);
  const save = useMutation({
    ...saveSavingsMutation(),
    onSuccess: ({ revision }, { body }) => {
      queryClient.setQueryData<SavingsData>(getSavingsQueryKey(), { revision, plan: body.plan });
      setDraft(draftOf(body.plan));
    },
  });
  const normalize = (rows: Entry[]) =>
    rows.map((row) => ({ name: row.name.trim(), amount: row.amount }));
  const plan = { accounts: normalize(draft.accounts), allocations: normalize(draft.allocations) };
  const dirty = JSON.stringify(plan) !== JSON.stringify(saved.plan);
  const invalid = [...plan.accounts, ...plan.allocations].some(
    (row) => !row.name || row.amount == null,
  );
  const total = sum(draft.accounts);
  const allocated = sum(draft.allocations);
  const free = total == null || allocated == null ? null : total - allocated;
  const overallocated = free != null && free < 0;
  function update(group: Group, rows: Entry[]) {
    save.reset();
    setDraft((current) => ({ ...current, [group]: rows }));
  }
  function reset() {
    save.reset();
    setDraft(draftOf(saved.plan));
  }

  return (
    <>
      <form
        id="savings-form"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!dirty || invalid || save.isPending) {
            return;
          }
          save.mutate({ body: { revision: saved.revision, plan: plan as SavingsPlan } });
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold tracking-tight">Savings</h2>
          <SaveBar
            id="savings"
            dirty={dirty}
            invalid={invalid}
            saving={save.isPending}
            saved={save.isSuccess}
            error={save.isError ? saveError(save.error) : undefined}
            undo={reset}
          />
        </div>
        <dl
          aria-live="polite"
          className="grid gap-4 rounded-2xl bg-emerald-950 p-5 text-white sm:grid-cols-3 sm:p-6"
        >
          <div className="flex items-center justify-between gap-2 sm:block">
            <dt className="text-sm text-emerald-100">Total savings</dt>
            <dd
              id="savings-total"
              className="text-xl font-semibold tracking-tight sm:mt-1 sm:text-2xl"
            >
              {money(total)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 sm:block sm:border-l sm:border-emerald-800 sm:pl-6">
            <dt className="text-sm text-emerald-100">Allocated</dt>
            <dd
              id="savings-assigned"
              className="text-xl font-semibold tracking-tight sm:mt-1 sm:text-2xl"
            >
              {money(allocated)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 sm:block sm:border-l sm:border-emerald-800 sm:pl-6">
            <dt id="unallocated-label" className="text-sm text-emerald-100">
              {overallocated ? "Overallocated" : "Total unallocated"}
            </dt>
            <dd
              id="savings-free"
              className={`text-xl font-semibold tracking-tight sm:mt-1 sm:text-2xl ${overallocated ? "text-orange-200" : ""}`}
            >
              {money(free)}
            </dd>
          </div>
        </dl>
        <fieldset
          disabled={save.isPending}
          className="grid min-w-0 items-start gap-4 lg:grid-cols-2"
        >
          {(["accounts", "allocations"] as const).map((group) => (
            <Entries
              key={group}
              group={group}
              rows={draft[group]}
              change={(rows) => update(group, rows)}
              add={() =>
                update(group, [...draft[group], { id: nextId.current--, name: "", amount: 0 }])
              }
            />
          ))}
        </fieldset>
      </form>
      <Card title="Investments" actions={<span className="text-sm text-muted">Coming soon</span>}>
        {null}
      </Card>
    </>
  );
}

/** Focus a new row once when it mounts, leaving edits to other rows uninterrupted. */
function focusNewEntry(input: HTMLInputElement | null) {
  input?.focus();
}

function Entries({
  group,
  rows,
  change,
  add,
}: {
  group: Group;
  rows: Entry[];
  change: (rows: Entry[]) => void;
  add: () => void;
}) {
  const account = group === "accounts";
  const name = account ? "Account" : "Category";
  const columns =
    "grid grid-cols-[minmax(0,1fr)_minmax(105px,0.75fr)_32px] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(124px,0.6fr)_36px]";
  const edit = (id: number, patch: Partial<Entry>) =>
    change(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  return (
    <Card title={account ? "Savings in" : "Allocations"}>
      <div className={`${columns} mb-2 text-xs font-semibold text-muted`}>
        <span>{name}</span>
        <span className="text-right">{account ? "Balance" : "Set aside"}</span>
      </div>
      <div id={group} className="mb-4 space-y-2">
        {rows.map((row) => {
          const label = row.name.trim() || `${name} name`;
          return (
            <div key={row.id} className={`${columns} entry`}>
              <input
                type="text"
                required
                maxLength={120}
                className={inputClass}
                ref={row.id < 0 ? focusNewEntry : undefined}
                aria-label={`${name} name`}
                placeholder={`${name} name`}
                value={row.name}
                onChange={(event) => edit(row.id, { name: event.target.value })}
              />
              <CurrencyInput
                required
                value={row.amount}
                min={account ? -10000000000 : 0}
                aria-label={`${label} amount`}
                className={`${inputClass} text-right`}
                change={(amount) => edit(row.id, { amount })}
                invalid={(bad) => {
                  if (bad) {
                    edit(row.id, { amount: null });
                  }
                }}
              />
              <button
                type="button"
                aria-label={`Remove ${label}`}
                title={`Remove ${label}`}
                className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-rose-50 hover:text-rose-700"
                onClick={() => change(rows.filter((entry) => entry.id !== row.id))}
              >
                <Trash2 size={16} aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
      <Button onClick={add} data-add={group}>
        <Plus size={16} aria-hidden />
        Add {name.toLowerCase()}
      </Button>
    </Card>
  );
}
