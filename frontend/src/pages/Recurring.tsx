import { useContext, useMemo, useState } from "react";
import type { Dashboard, Forecast, RecurringItem } from "../api/generated";
import { amountColumn } from "../components/table/amountColumn";
import { DataTable, type TableColumn } from "../components/table/DataTable";
import { useTableState } from "../components/table/useTableState";
import { Card, Select, StatusBadge } from "../components/ui";
import { DemoMode } from "../setup/Demo";
import { money } from "../utils";
import { useUrlFilters } from "./useUrlFilters";

const recurringColumns: TableColumn<RecurringItem>[] = [
  {
    id: "service",
    header: "Service",
    value: (item) => item.name,
    hideable: false,
    cellClassName: "font-medium",
  },
  { id: "category", header: "Category", value: (item) => item.category },
  { id: "frequency", header: "Frequency", value: (item) => item.frequency },
  amountColumn("amount", "Amount", (item) => item.amount),
  {
    id: "status",
    header: "Status",
    value: (item) => item.status,
    cell: (item) => <StatusBadge status={item.status} />,
  },
  {
    id: "billing",
    header: "Billing / renewal",
    value: (item) => item.renewal_month || item.final_payment || item.billing_day || "Unknown",
  },
  {
    id: "notes",
    header: "Notes",
    value: (item) => item.note,
    cell: (item) => <span className="block min-w-48 max-w-md text-muted">{item.note}</span>,
  },
];

/** Show the recurring forecast and filter its services by status. */
export function Recurring({ forecast, active }: { forecast: Forecast; active: boolean }) {
  const statuses = useMemo(
    () => [...new Set(forecast.items.map((item) => item.status))].sort(),
    [forecast.items],
  );
  const demo = useContext(DemoMode);
  const [demoFilter, setDemoFilter] = useState("");
  const { params, change } = useUrlFilters(active && !demo, "status", statuses);
  const state = useTableState(
    "recurring",
    recurringColumns.map((column) => column.id),
  );
  const filter = demo ? demoFilter : (params?.get("status") ?? "");

  const subscriptions = forecast.items
    .filter(
      (item) =>
        item.forecast_active && item.frequency === "monthly" && item.category === "Subscriptions",
    )
    .reduce((sum, item) => sum + item.amount, 0);
  const costs = [
    ["Monthly subscriptions", subscriptions],
    ["Other monthly services", forecast.monthly - subscriptions],
    ["Monthly bills", forecast.monthly],
    ["Quarterly costs", forecast.quarterly],
    ["Annual costs", forecast.annual],
    ["Monthly equivalent", forecast.monthly_equivalent],
  ] as const;
  return (
    <>
      <Card
        title="Recurring forecast"
        actions={<span className="text-sm text-muted">As of {forecast.as_of}</span>}
      >
        <dl className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
          {costs.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="mt-1 text-xl font-semibold tracking-tight">{money(value)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 text-sm text-muted">
          Monthly equivalent includes {money(forecast.quarterly_monthly_equivalent)} for quarterly
          purchases and {money(forecast.annual_monthly_equivalent)} for annual renewals.
        </p>
        {forecast.ending_monthly > 0 && (
          <p className="mt-2 text-sm">
            Monthly after planned endings{" "}
            <b>{money(forecast.monthly_equivalent - forecast.ending_monthly)}</b>
          </p>
        )}
      </Card>
      <Card
        title="Recurring services"
        actions={
          <label htmlFor="budget-status" className="flex items-center gap-2 text-sm font-medium">
            Status
            <Select
              id="budget-status"
              value={filter}
              onChange={(event) => {
                if (demo) {
                  setDemoFilter(event.target.value);
                } else {
                  change({ status: event.target.value });
                }
                state.setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {statuses.map((status) => (
                <option key={status} value={status}>
                  {status[0].toUpperCase() + status.slice(1)}
                </option>
              ))}
            </Select>
          </label>
        }
      >
        <DataTable
          id="recurring"
          label="Recurring services"
          state={state}
          columns={recurringColumns}
          rows={forecast.items.filter((item) => !filter || item.status === filter)}
        />
      </Card>
    </>
  );
}

/** Compare the latest matched charge with the recurring budget. */
function observation(item: RecurringItem, data: Dashboard, latest?: string) {
  if (!item.forecast_active) {
    return "Excluded from forecast";
  }
  if (item.frequency !== "monthly") {
    return `Budgeted ${item.frequency}`;
  }
  if (latest && Object.hasOwn(item.actual_by_period, latest)) {
    const difference = item.actual_by_period[latest] - item.amount;
    return difference ? `Different from budget: ${money(difference)}` : "Matches budget";
  }
  return latest && data.periods[latest].complete
    ? "No matched charge in latest complete period. Verify."
    : "No matched charge in latest period / incomplete coverage";
}

/** Display actual charges alongside the budget for each service. */
export function Actuals({ data }: { data: Dashboard }) {
  const months = Object.keys(data.periods).sort();
  return (
    <Card title="Recurring actuals vs budget">
      <DataTable<RecurringItem>
        id="actuals"
        label="Recurring actuals vs budget"
        rows={data.forecast.items}
        columns={[
          { id: "service", header: "Service", pin: "left", value: (item) => item.name },
          amountColumn("budget", "Budget amount", (item) => item.amount),
          { id: "frequency", header: "Frequency", value: (item) => item.frequency },
          ...months.map((month) =>
            amountColumn<RecurringItem>(month, month, (item) => item.actual_by_period[month]),
          ),
          {
            id: "observation",
            header: "Latest observation",
            value: (item) => observation(item, data, months.at(-1)),
            cellClassName: "min-w-48",
          },
        ]}
      />
      <p className="mt-4 text-sm text-muted">
        Only matched merchant charges are shown. A dash indicates no match. Historical amounts are
        preserved.
      </p>
    </Card>
  );
}
