import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { MonthlyData, MonthlySnapshot } from "../api/generated";
import {
  getMonthlyOptions,
  getMonthlyQueryKey,
  saveMonthlyMutation,
} from "../api/generated/@tanstack/react-query.gen";
import { MonthPicker } from "../components/MonthPicker";
import { SaveBar } from "../components/SaveBar";
import { Alert, Card, CurrencyInput, inputClass } from "../components/ui";
import { localMonth, money, saveError } from "../utils";
import { MonthlyBills } from "./MonthlyBills";
import { CashPosition } from "./MonthlyCash";
import { History } from "./MonthlyHistory";
import { defaultPlan, editField, type Overrides, type Plans } from "./monthlyPlan";
import { totals } from "./monthlyTotals";

/** Load locally saved plans and any imported history. */
export function Monthly() {
  const { data, isPending } = useQuery(getMonthlyOptions());
  if (isPending) {
    return <p role="status">Loading monthly plans…</p>;
  }
  if (!data) {
    return <Alert>Local overrides could not be loaded. Refresh to try again.</Alert>;
  }
  if (!data.snapshot) {
    return <Alert>Monthly plans are unavailable. Refresh to try again.</Alert>;
  }
  return <Planner source={data.snapshot} plans={data.plans} />;
}

/** Keep draft overrides local until the user saves or discards the selected month. */
function Planner({ source, plans }: { source: MonthlySnapshot; plans: Plans }) {
  const [month, setMonth] = useState(() => {
    const today = localMonth();
    if (source.initialMonth && (source.initialMonth > today || Object.keys(plans).length <= 1)) {
      return source.initialMonth;
    }
    if (today < source.firstMonth) {
      return source.firstMonth;
    }
    return today;
  });
  const [edits, setEdits] = useState<Overrides>(() => plans[month]?.plan ?? {});
  const [invalid, setInvalid] = useState("");
  const queryClient = useQueryClient();
  const save = useMutation({
    ...saveMonthlyMutation(),
    onSuccess: ({ revision }, { body }) => {
      queryClient.setQueryData<MonthlyData>(
        getMonthlyQueryKey(),
        (old) =>
          old && {
            ...old,
            plans: { ...old.plans, [body.month]: { revision, plan: body.plan } },
          },
      );
    },
  });
  const { base, cashSource, confirmed, notes, warnings } = defaultPlan(source, plans, month);
  const fields = { ...base, ...edits };
  const summary = totals(fields, source, month);
  const balanceLabel = source.spendingCash ? "Spending cash" : "Chequing balance";
  const contributions = source.contributions[month] ?? [];
  const saved = plans[month]?.plan ?? {};
  const dirty =
    Object.keys(edits).length !== Object.keys(saved).length ||
    Object.keys(edits).some((key) => edits[key] !== saved[key]);

  /** Restore the last saved edits for this month. */
  function openMonth(key: string) {
    setMonth(key);
    setEdits(plans[key]?.plan ?? {});
    setInvalid("");
    save.reset();
  }

  /** Confirm before discarding changes to the selected month. */
  function chooseMonth(key: string) {
    if (save.isPending || !/^20\d\d-(0[1-9]|1[0-2])$/.test(key) || key < source.firstMonth) {
      return;
    }
    if ((dirty || invalid) && !window.confirm("Discard unsaved changes for this month?")) {
      return;
    }
    openMonth(key);
    document.getElementById("monthly")?.scrollIntoView();
  }

  /** Apply a change to the draft only. */
  function change(key: string, value: number | boolean | null) {
    save.reset();
    setEdits((current) => editField(base, current, key, value));
  }

  /** Render a currency input with a visible indicator for local edits. */
  function amount(key: string, label: string) {
    const balance = key === "cash" || key === "reserve";
    return (
      <CurrencyInput
        id={balance ? key : undefined}
        aria-label={label}
        data-field={key}
        value={fields[key] as number | null}
        min={key === "cash" ? -10000000000 : 0}
        placeholder={key === "cash" ? "Enter balance" : "—"}
        change={(value) => change(key, value)}
        invalid={(bad) => setInvalid(bad ? key : "")}
        className={`${inputClass} w-full text-right ${balance ? "mt-2 text-base" : "sm:max-w-28"} ${key in edits ? "border-brand bg-emerald-50" : ""}`}
      />
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-semibold tracking-tight">Monthly cash</h2>
          <MonthPicker
            month={month}
            chooseMonth={chooseMonth}
            firstMonth={source.firstMonth}
            disabled={save.isPending}
          />
        </div>
        <SaveBar
          id="plan"
          dirty={dirty}
          invalid={!!invalid}
          saving={save.isPending}
          saved={save.isSuccess || Object.hasOwn(plans, month)}
          error={save.isError ? saveError(save.error) : undefined}
          undo={() => openMonth(month)}
          save={() =>
            save.mutate({
              body: { month, plan: edits, revision: plans[month]?.revision ?? 0 },
            })
          }
        />
      </div>
      {warnings.length > 0 && <Alert>{warnings.join(" ")}</Alert>}
      <fieldset
        id="plan-editor"
        disabled={save.isPending}
        className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(275px,1fr)_minmax(0,2.3fr)]"
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-1">
          <CashPosition summary={summary} />
          <Card title="Cash on hand">
            <label htmlFor="cash" className="block text-sm font-semibold">
              {balanceLabel}
              {amount("cash", balanceLabel)}
              <span id="cash-source" className="mt-1 block text-xs font-normal text-muted">
                {cashSource}
              </span>
            </label>
            <label htmlFor="reserve" className="mt-4 block text-sm font-semibold">
              Reserve to keep{amount("reserve", "Reserve to keep")}
            </label>
            <p className="mt-4 text-sm text-muted">
              Update cash after a payment clears. Marking a bill paid only clears its remaining
              amount.
            </p>
          </Card>
          {contributions.length > 0 && (
            <Card title="Scheduled savings">
              {contributions.map(({ id, name, due, remaining, spending }) => (
                <p key={id} className="text-sm">
                  {name} · {due} · {money(remaining)} still due
                  {!spending && " · Outside spending cash"}
                </p>
              ))}
            </Card>
          )}
        </div>
        <MonthlyBills
          source={source}
          month={month}
          fields={fields}
          base={base}
          edits={edits}
          summary={summary}
          confirmed={confirmed}
          notes={notes}
          amount={amount}
          change={change}
        />
      </fieldset>
      <History
        source={source}
        plans={plans}
        selected={month}
        chooseMonth={chooseMonth}
        disabled={save.isPending}
      />
    </>
  );
}
