import type { SpendingTransaction } from "../api/generated";
import { MonthPicker } from "../components/MonthPicker";
import { transactionColumns } from "../components/TransactionTable";
import { DataTable } from "../components/table/DataTable";
import { Card } from "../components/ui";

/** Drill into the fictional purchases already included in the preview response. */
export function DemoSpending({
  transactions,
  month,
  months,
  chooseMonth,
}: {
  transactions: SpendingTransaction[];
  month: string;
  months: string[];
  chooseMonth: (month: string) => void;
}) {
  return (
    <Card
      title="Transactions"
      actions={<MonthPicker month={month} months={months} chooseMonth={chooseMonth} />}
    >
      <DataTable
        id="demo-transactions"
        label="Transactions"
        rows={transactions.filter((row) => row.date.startsWith(month))}
        columns={transactionColumns}
        rowId={(row) => row.id}
      />
    </Card>
  );
}
