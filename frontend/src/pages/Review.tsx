import { Download } from "lucide-react";
import type { Dashboard } from "../api/generated";
import { amountColumn } from "../components/table/amountColumn";
import { DataTable } from "../components/table/DataTable";
import { Card, Details } from "../components/ui";
import { ReviewQueue } from "./ReviewQueue";

/** Place flagged transactions alongside account coverage and excluded movements. */
export function Review({ data, active }: { data: Dashboard; active: boolean }) {
  const coverage = Object.entries(data.coverage)
    .sort()
    .map(([account, dates]) => ({
      account,
      ranges: dates
        .slice()
        .sort()
        .map((range) => range.join(" – "))
        .join(", "),
    }));
  const excluded = Object.entries(data.periods).flatMap(([month, period]) =>
    Object.entries(period.excluded).map(([kind, amount]) => ({ month, kind, amount })),
  );
  return (
    <>
      <Card
        title="Needs review"
        actions={
          <div className="flex flex-wrap gap-4 text-sm">
            <a href="/review.csv" download className="flex items-center gap-2">
              <Download size={16} aria-hidden />
              Review CSV
            </a>
            <a href="/ledger.csv" download className="flex items-center gap-2">
              <Download size={16} aria-hidden />
              Full ledger CSV
            </a>
          </div>
        }
      >
        <p className="mb-3 text-sm leading-relaxed text-muted">
          These transactions need a second look. Check the Reason column for possible duplicates,
          unclear categories or charges from cancelled subscriptions.
        </p>
        <ReviewQueue active={active} />
      </Card>
      <h2 className="pt-2 text-lg font-semibold tracking-tight">
        Data Quality &amp; Reconciliation
      </h2>
      <Details
        title="Coverage by account"
        description="See which dates your imports cover for each account. If a file has no date range, we use its first and last transactions, so a gap may simply mean there was no activity."
      >
        <DataTable
          id="coverage"
          label="Coverage by account"
          rows={coverage}
          rowId={(row) => row.account}
          columns={[
            { id: "account", header: "Account", hideable: false, value: (row) => row.account },
            { id: "ranges", header: "Export ranges or observed dates", value: (row) => row.ranges },
          ]}
        />
      </Details>
      <Details
        title="Excluded movements"
        description="These totals show what we left out of net spending each period, including income, rewards and transfers. We exclude credit card payments so each purchase counts only once."
      >
        <DataTable<(typeof excluded)[number]>
          id="excluded"
          label="Excluded movements"
          rows={excluded}
          columns={[
            { id: "period", header: "Period", hideable: false, value: (row) => row.month },
            { id: "kind", header: "Excluded movement", hideable: false, value: (row) => row.kind },
            amountColumn("amount", "Signed amount", (row) => row.amount),
          ]}
        />
      </Details>
    </>
  );
}
