import {
  type GetTransactionsData,
  getTransactions,
  type SpendingTransaction,
  type TransactionPage,
} from "../api/generated";
import { money } from "../utils";
import { DataTable, type TableColumn } from "./table/DataTable";
import type { TableState } from "./table/useTableState";

export const transactionColumns = [
  {
    id: "date",
    header: "Date",
    value: (row) => row.date,
    descFirst: true,
    hideable: false,
    className: "whitespace-nowrap",
  },
  {
    id: "merchant",
    header: "Merchant",
    value: (row) => row.merchant,
    hideable: false,
    cell: (row) => (
      <div className="min-w-24 max-w-28 wrap-anywhere sm:min-w-40 sm:max-w-sm">
        <strong className="font-medium">{row.merchant}</strong>
        {row.description !== row.merchant && (
          <p className="mt-1 text-xs text-muted">{row.description}</p>
        )}
      </div>
    ),
  },
  { id: "category", header: "Category", value: (row) => row.category },
  { id: "account", header: "Account", value: (row) => row.account },
  {
    id: "amount",
    header: "Amount",
    value: (row) => row.amount,
    numeric: true,
    pin: "right",
    cell: (row) => (
      <div>
        <strong className={row.amount < 0 ? "text-blue-700" : ""}>{money(row.amount)}</strong>
        {row.kind === "refund" && <p className="text-xs text-blue-700">Refund</p>}
        {row.status !== "posted" && (
          <p className="text-xs text-amber-800 capitalize">{row.status}</p>
        )}
      </div>
    ),
  },
] satisfies (TableColumn<SpendingTransaction> & { id: keyof SpendingTransaction })[];

export function TransactionTable({
  page,
  state,
  pending,
  empty,
  query,
}: {
  query: GetTransactionsData["query"];
  page?: TransactionPage;
  state: TableState;
  pending: boolean;
  empty: string;
}) {
  return (
    <DataTable
      id="transactions"
      label="Transactions"
      columns={transactionColumns}
      state={state}
      readPage={async (page, signal) =>
        (
          await getTransactions({
            query: { ...query, page, page_size: 100 },
            signal,
            throwOnError: true,
          })
        ).data
      }
      rows={page?.items ?? []}
      rowId={(row) => row.id}
      total={page?.total_count ?? 0}
      pending={pending}
      empty={empty}
    />
  );
}
