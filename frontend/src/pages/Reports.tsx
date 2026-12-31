import { lazy, Suspense, useContext } from "react";
import type { Dashboard, Period } from "../api/generated";
import { RankedBarList } from "../components/RankedBarList";
import { amountColumn } from "../components/table/amountColumn";
import { DataTable, type TableColumn } from "../components/table/DataTable";
import { Card, Details, StatusBadge } from "../components/ui";
import { DemoMode } from "../setup/Demo";
import { money, monthLabel, periodChange } from "../utils";
import { spendingLink } from "./urlFilters";

type ReportProps = { data: Dashboard };
const AmountBarChart = lazy(() => import("../components/AmountBarChart"));

/** Open a month's purchases inside the current dashboard. */
export function Overview({
  data,
  active,
  openSpending,
}: ReportProps & { active: boolean; openSpending: (month: string) => void }) {
  const periods = Object.entries(data.periods).sort(([a], [b]) => a.localeCompare(b));
  const demo = useContext(DemoMode);
  return (
    <Card
      title="Monthly spending"
      actions={
        <span className="text-sm text-muted">
          Total for all periods <strong className="ml-1 text-ink">{money(data.net)}</strong>
        </span>
      }
    >
      {active && periods.length > 0 && (
        <div className="mb-5">
          <div className="mb-2 flex flex-wrap gap-4 text-xs text-muted">
            {periods.some(([, period]) => period.complete) && (
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-brand" />
                Complete
              </span>
            )}
            {periods.some(([, period]) => !period.complete) && (
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-[#73ab9c]" />
                Partial or unverified coverage
              </span>
            )}
          </div>
          <Suspense fallback={<div className="h-56" />}>
            <AmountBarChart
              points={periods.map(([key, { total, complete }]) => ({ key, total, complete }))}
              label={monthLabel}
              select={openSpending}
            />
          </Suspense>
        </div>
      )}
      <DataTable<[string, Period]>
        id="overview"
        label="Monthly spending"
        rows={periods}
        rowId={([month]) => month}
        columns={[
          {
            id: "period",
            header: "Period",
            pin: "left",
            value: ([month]) => month,
            cell: ([month]) =>
              demo ? (
                <button
                  type="button"
                  className="whitespace-nowrap text-brand underline"
                  aria-label={`View spending for ${monthLabel(month)}`}
                  onClick={() => openSpending(month)}
                >
                  {month}
                </button>
              ) : (
                <a
                  className="whitespace-nowrap"
                  href={spendingLink(month)}
                  aria-label={`View spending for ${monthLabel(month)}`}
                  onClick={(event) => {
                    if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) {
                      return;
                    }
                    event.preventDefault();
                    openSpending(month);
                  }}
                >
                  {month}
                </a>
              ),
          },
          {
            id: "dates",
            header: "Dates",
            className: "whitespace-nowrap",
            value: ([, p]) => `${p.start} – ${p.end}`,
          },
          {
            id: "coverage",
            header: "Coverage",
            className: "whitespace-nowrap",
            value: ([, p]) => (p.complete ? "Complete" : "Partial / unverified"),
            cell: ([, p]) => (
              <StatusBadge status={p.complete ? "Complete" : "Partial / unverified"} />
            ),
          },
          amountColumn("purchases", "Purchases", ([, p]) => p.charges),
          amountColumn("refunds", "Refunds", ([, p]) => p.refunds),
          {
            ...amountColumn<[string, Period]>("net", "Net spending", ([, p]) => p.total),
            cellClassName: "font-bold",
          },
          amountColumn("pending", "Pending excluded", ([, p]) => p.pending),
        ]}
      />
      <p className="mt-4 text-sm text-muted">
        Coverage is inferred from export filters or observed dates. Spending comparisons can include
        partial periods.
      </p>
    </Card>
  );
}

/** Compare category or grocery totals across the available reporting periods. */
function Breakdown({ data, group }: ReportProps & { group: "categories" | "groceries" }) {
  const months = Object.keys(data.periods).sort();
  const latest = months.at(-1);
  const names = new Set(months.flatMap((key) => Object.keys(data.periods[key][group])));
  const categories = group === "categories";
  const rows = Array.from(names)
    .sort()
    .map((name) => ({
      name,
      change:
        categories && latest
          ? periodChange(data.periods, latest, (period) => period.categories[name] ?? 0)
          : null,
    }));
  const columns: TableColumn<(typeof rows)[number]>[] = [
    {
      id: "name",
      header: categories ? "Category" : "Store",
      pin: "left",
      value: (row) => row.name,
    },
    ...months.map((month) =>
      amountColumn<(typeof rows)[number]>(
        month,
        month,
        (row) => data.periods[month][group][row.name] ?? 0,
      ),
    ),
  ];
  if (categories) {
    columns.push({
      id: "change",
      header: "Latest MoM change",
      numeric: true,
      value: (row) => row.change?.cents,
      cell: ({ change }) =>
        change ? money(change.cents) + (change.percent ? ` (${change.percent})` : "") : "—",
    });
  }
  return (
    <DataTable
      id={group}
      label={categories ? "Category trends" : "Groceries by merchant"}
      columns={columns}
      rows={rows}
      rowId={(row) => row.name}
    />
  );
}

export function Categories({ data }: ReportProps) {
  const latest = Object.keys(data.periods).sort().at(-1);
  return (
    <>
      <Card title="Category trends">
        <Breakdown data={data} group="categories" />
      </Card>
      <Details title="Spending by category · latest period">
        <RankedBarList amounts={latest ? data.periods[latest].categories : {}} />
      </Details>
    </>
  );
}

export function Groceries({ data }: ReportProps) {
  return (
    <Card title="Groceries by merchant">
      <Breakdown data={data} group="groceries" />
    </Card>
  );
}
