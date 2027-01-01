import type { MonthlySnapshot } from "../api/generated";
import { amountColumn } from "../components/table/amountColumn";
import { DataTable, type TableColumn } from "../components/table/DataTable";
import { Card, StatusBadge } from "../components/ui";
import { monthLabel } from "../utils";
import { defaultPlan, type Plans } from "./monthlyPlan";
import { billApplies, importedHistory, isConfirmed } from "./monthlySources";
import { totals } from "./monthlyTotals";

/** Open a historical month and show payment status only for confirmed periods. */
export function History({
  source,
  plans,
  selected,
  chooseMonth,
  disabled,
}: {
  source: MonthlySnapshot;
  plans: Plans;
  selected: string;
  chooseMonth: (month: string) => void;
  disabled: boolean;
}) {
  const rows = [
    ...new Set([
      ...Object.keys(source.history),
      ...Object.keys(source.billMonths),
      ...Object.keys(plans),
    ]),
  ]
    .sort()
    .reverse()
    .map((month) => {
      const imported = importedHistory(source, month);
      if (!imported) {
        const { base } = defaultPlan(source, plans, month);
        const fields = { ...base, ...plans[month]?.plan };
        const summary = totals(fields, source, month);
        return {
          month,
          values: source.billDefaults.map((bill) =>
            billApplies(bill, source.initialMonth, month)
              ? (fields[`amount-${bill.index}`] as number | null)
              : null,
          ),
          total: summary.missingTotal ? null : summary.total,
          status: undefined,
        };
      }
      const outstanding = Object.entries(plans[month]?.plan ?? {}).some(
        ([field, amount]) =>
          field.startsWith("remaining-") && typeof amount === "number" && amount > 0,
      );
      const status = outstanding ? "Balance due" : "Paid";
      const amounts = imported.slice(0, -1);
      return {
        month,
        values: source.billDefaults.map((bill) =>
          billApplies(bill, source.initialMonth, month) ? amounts[bill.index] : null,
        ),
        total: imported.at(-1),
        status: isConfirmed(source, month) ? status : undefined,
      };
    });
  /** A saved or imported month with its original total and any payment confirmation. */
  type HistoryRow = (typeof rows)[number];
  const columns: TableColumn<HistoryRow>[] = [
    {
      id: "month",
      header: "Month",
      rowHeader: true,
      pin: "left",
      descFirst: true,
      value: (row) => row.month,
      cell: ({ month }) => (
        <button
          type="button"
          className="print-visible font-semibold text-brand hover:underline"
          aria-current={selected === month}
          disabled={disabled}
          onClick={() => chooseMonth(month)}
        >
          {monthLabel(month)}
        </button>
      ),
    },
    {
      id: "status",
      header: "Payment status",
      value: (row) => row.status,
      cellClassName: "payment-status text-right",
      cell: ({ status }) => (status ? <StatusBadge status={status} /> : "—"),
    },
    amountColumn("total", "Month total", (row) => row.total),
    ...source.names.map((name, i) =>
      amountColumn<HistoryRow>(
        `bill-${source.billDefaults[i].index}`,
        name,
        (row) => row.values[i],
      ),
    ),
  ];
  return (
    <Card title="Monthly history">
      {source.asOf && (
        <p className="mb-4 text-sm text-muted">
          Imported through {source.asOf}. Open a month to see its local overrides.
        </p>
      )}
      <DataTable
        id="history"
        label="Monthly history"
        empty="Save a plan to add it to your history."
        rows={rows}
        columns={columns}
        rowId={(row) => row.month}
        headId="history-head"
        bodyId="history-body"
        tableClassName="whitespace-nowrap"
        rowProps={({ month }) => ({
          "data-month": month,
          className: selected === month ? "[&>td]:bg-emerald-50! [&>th]:bg-emerald-50!" : undefined,
        })}
      />
    </Card>
  );
}
