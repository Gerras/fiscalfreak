import { ExternalLink } from "lucide-react";
import type { MonthlySnapshot } from "../api/generated";
import { amountColumn } from "../components/table/amountColumn";
import { DataTable, type TableColumn } from "../components/table/DataTable";
import { Card, StatusBadge } from "../components/ui";
import { monthLabel } from "../utils";
import { isConfirmed, type Plans } from "./monthlyPlan";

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
  const rows = Object.keys(source.history)
    .sort()
    .reverse()
    .map((month) => {
      const outstanding = Object.entries(plans[month]?.plan ?? {}).some(
        ([field, amount]) =>
          field.startsWith("remaining-") && typeof amount === "number" && amount > 0,
      );
      const status = outstanding ? "Balance due" : "Paid";
      return {
        month,
        values: source.history[month],
        status: isConfirmed(source, month) ? status : undefined,
      };
    });
  /** A sheet month with its locally confirmed payment status. */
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
    amountColumn("total", "Sheet total", (row) => row.values[9]),
    ...source.names.map((name, i) =>
      amountColumn<HistoryRow>(`bill-${i}`, name, (row) => row.values[i]),
    ),
  ];
  return (
    <Card
      title="Monthly history"
      actions={
        source.sheetUrl && (
          <a
            className="flex items-center gap-2 text-sm"
            href={source.sheetUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open Google Sheet <ExternalLink size={15} aria-hidden />
          </a>
        )
      }
    >
      <p className="mb-4 text-sm text-muted">
        {source.asOf
          ? `Monthly snapshot · ${source.asOf}. Local overrides appear in the plan above.`
          : "Enter your balances and bills above, or import a Monthly sheet to populate history."}
      </p>
      <DataTable
        id="history"
        label="Monthly history"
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
