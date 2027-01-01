import type { ReactNode } from "react";
import type { MonthlySnapshot } from "../api/generated";
import { DataTable, type TableColumn } from "../components/table/DataTable";
import { Button, Card } from "../components/ui";
import { money } from "../utils";
import { type Fields, labels, type Overrides, settings } from "./monthlyPlan";
import { billApplies } from "./monthlySources";
import type { totals } from "./monthlyTotals";

/** Edit full and remaining bill amounts, payment flags and monthly settings. */
export function MonthlyBills({
  source,
  month,
  fields,
  base,
  edits,
  summary,
  confirmed,
  notes,
  amount,
  change,
}: {
  source: MonthlySnapshot;
  month: string;
  fields: Fields;
  base: Fields;
  edits: Overrides;
  summary: ReturnType<typeof totals>;
  confirmed: boolean;
  notes: string[];
  amount: (key: string, label: string) => ReactNode;
  change: (key: string, value: number | boolean | null) => void;
}) {
  /** Format overrides as payment amounts or settings. */
  function formatOverride(value: number | boolean | null) {
    if (typeof value === "boolean") {
      return value ? "Yes" : "No";
    }
    return money(value);
  }

  const bills = source.names
    .map((name, position) => {
      const { index, schedule } = source.billDefaults[position];
      return { name, position, i: index, scheduled: schedule && month >= schedule.start };
    })
    .filter(
      ({ i, position }) =>
        billApplies(source.billDefaults[position], source.initialMonth, month) &&
        Object.hasOwn(fields, `amount-${i}`),
    );
  if (bills.length === 0) {
    return <Card title="Bills">No bills due this month.</Card>;
  }
  /** Preserve each bill’s original position for the indexed plan fields. */
  type Bill = (typeof bills)[number];
  const billColumns: TableColumn<Bill>[] = [
    {
      id: "bill",
      header: "Bill",
      rowHeader: true,
      value: (bill) => bill.name,
      headerClassName: "w-[36%] px-1 py-3 sm:w-[42%]",
      cellClassName: "font-medium wrap-anywhere max-sm:col-span-3 sm:px-1 sm:py-3",
      cell: ({ name, position }) => (
        <>
          {name}
          <small
            className={`mt-1 block text-xs font-normal ${source.billDefaults[position].card && !notes[position].startsWith("Statement") ? "text-amber-800" : "text-muted"}`}
          >
            {notes[position]}
            {!source.billDefaults[position].spending && " · Outside spending cash"}
          </small>
        </>
      ),
    },
    ...["amount", "remaining"].map(
      (field): TableColumn<Bill> => ({
        id: field,
        header: labels[field],
        numeric: true,
        value: ({ i }) => fields[`${field}-${i}`] as number | null,
        headerClassName: "px-1",
        cellClassName: "sm:px-1",
        cell: ({ name, i }) => (
          <>
            <span className="mb-1 block text-left text-xs text-muted sm:hidden">
              {labels[field]}
            </span>
            {amount(`${field}-${i}`, `${name} ${labels[field]}`)}
          </>
        ),
      }),
    ),
    {
      id: "paid",
      header: "Paid",
      center: true,
      value: ({ i }) => Number(fields[`remaining-${i}`] === 0),
      headerClassName: "w-[15%] px-1 sm:w-[12%]",
      cellClassName: "max-sm:pb-1.5",
      cell: ({ name, i }) => {
        const paid = fields[`remaining-${i}`] === 0;
        const disabled = confirmed && fields[`amount-${i}`] == null && paid;
        return (
          <>
            <span className="mb-2 block text-xs text-muted sm:hidden">Paid</span>
            <input
              type="checkbox"
              data-field={`paid-${i}`}
              aria-label={`${name} Paid`}
              disabled={disabled}
              checked={!disabled && paid}
              onChange={(event) => change(`paid-${i}`, event.target.checked)}
            />
          </>
        );
      },
    },
  ];
  const settingsColumns: TableColumn<Bill>[] = [
    {
      id: "bill",
      header: "Bill",
      rowHeader: true,
      value: (bill) => bill.name,
      className: "px-2 py-3 font-medium",
    },
    ...Object.entries(settings).map(
      ([field, label]): TableColumn<Bill> => ({
        id: field,
        header: label,
        center: true,
        headerClassName: "px-2",
        value: ({ i }) => Number(fields[`${field}-${i}`]),
        cell: ({ name, i, scheduled }) =>
          field === "carry" && scheduled ? (
            <span className="text-xs text-muted">Scheduled</span>
          ) : (
            <input
              type="checkbox"
              data-field={`${field}-${i}`}
              aria-label={`${name} ${label}`}
              checked={Boolean(fields[`${field}-${i}`])}
              onChange={(event) => change(`${field}-${i}`, event.target.checked)}
            />
          ),
      }),
    ),
  ];

  return (
    <Card
      title="Bills"
      actions={
        <b id="bill-total" className="text-sm">
          {summary.missingTotal ? "Known total " : "Month total "}
          {money(summary.total)}
        </b>
      }
    >
      <p className="mb-3 text-sm text-muted">
        The month total follows the history settings. Cash calculations use the amounts still due.
      </p>
      <DataTable
        fixed
        id="bills"
        label="Bills"
        rows={bills}
        columns={billColumns}
        bodyId="plan-bills"
        rowId={(row) => String(row.i)}
        tableClassName="table-fixed [&_thead]:bg-paper [&_thead]:text-xs [&_thead]:text-muted max-sm:[&_thead]:sr-only"
        rowProps={() => ({
          className:
            "border-b border-line max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] max-sm:items-end max-sm:gap-2 max-sm:py-3",
        })}
      />
      <details className="mt-4">
        <summary className="text-sm font-semibold text-brand">Bill settings</summary>
        <p className="my-3 text-sm text-muted">
          Choose which bills count by the 15th, which count in the month total, and which amounts
          carry into the next month.
        </p>
        <DataTable
          fixed
          id="bill-settings"
          label="Bill settings"
          rows={bills}
          columns={settingsColumns}
          bodyId="plan-options"
          rowId={(row) => String(row.i)}
          tableClassName="[&_thead]:bg-paper [&_thead]:text-xs [&_thead]:text-muted"
          rowProps={() => ({ className: "border-b border-line" })}
        />
      </details>
      {Object.keys(edits).length > 0 && (
        <div id="plan-differences" className="mt-5">
          <h3 className="mb-2 font-semibold">Local overrides</h3>
          <div id="plan-changes" className="space-y-2">
            {Object.entries(edits).map(([key, value]) => {
              const [field, index] = key.split("-");
              const bill = bills.find(({ i }) => i === Number(index));
              if (index != null && !bill) {
                return null;
              }
              const name = bill ? `${bill.name} · ${labels[field]}` : labels[field];
              return (
                <div
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <span>
                    {name} · {formatOverride(value)}
                  </span>
                  <Button onClick={() => change(key, null)}>
                    Use default {formatOverride(base[key])}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}
