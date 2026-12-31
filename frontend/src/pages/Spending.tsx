import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, CalendarDays, CircleDollarSign, ShoppingBag } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { Dashboard } from "../api/generated";
import { getSpendingSummaryOptions } from "../api/generated/@tanstack/react-query.gen";
import { MonthPicker } from "../components/MonthPicker";
import { Alert, Card, StatCard, StatGrid, StatusBadge } from "../components/ui";
import { localMonth, money, monthLabel } from "../utils";
import { SpendingReport } from "./SpendingReport";
import { dailyAmounts, spendingStats } from "./spendingMetrics";
import { useUrlFilters } from "./useUrlFilters";

/** Share the selected period and its unfiltered summary between the cards and report. */
export function useSpending(data: Dashboard, active: boolean) {
  const months = useMemo(() => Object.keys(data.periods).sort(), [data.periods]);
  const { params, change } = useUrlFilters(active, "month", months, months.at(-1));
  const month = params?.get("month") ?? "";
  const period = data.periods[month];
  const report = useQuery({
    ...getSpendingSummaryOptions({ query: { period: month } }),
    enabled: active && !!period,
  });
  const summary = report.data;
  const days = useMemo(
    () => (period ? dailyAmounts(period, summary?.daily ?? {}) : []),
    [period, summary],
  );
  return {
    months,
    month,
    period,
    summary,
    days,
    params,
    change,
    cycle: !!data.cycle_day,
    report,
  };
}

/** Data shared by the spending cards and period selector. */
export type SpendingState = ReturnType<typeof useSpending>;

/** Keep the household's spending filters and queries outside the preview. */
export function LiveSpending({
  data,
  active,
  children,
}: {
  data: Dashboard;
  active: boolean;
  children: (state: SpendingState) => ReactNode;
}) {
  return children(useSpending(data, active));
}

function localDay() {
  const now = new Date();
  return `${localMonth(now)}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Refresh the daily average at each local midnight. */
function useToday() {
  const [today, setToday] = useState(localDay);
  useEffect(() => {
    let timer: number;
    function schedule() {
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(() => {
        setToday(localDay());
        schedule();
      }, midnight.getTime() - Date.now());
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, []);
  return today;
}

export function SpendingSummary({
  periods,
  state,
}: {
  periods: Dashboard["periods"];
  state: SpendingState;
}) {
  const { month, period, summary, days, cycle } = state;
  const today = useToday();
  if (!period) {
    return null;
  }
  const largest = summary?.largest;
  const { average, count, open, comparison } = spendingStats(
    periods,
    month,
    today,
    days,
    !!summary,
  );
  const unit = cycle ? "cycle" : "month";
  const averageDetail = `${count} ${count === 1 ? "day" : "days"}${open ? " through today" : ""}`;
  const unavailableComparison = open
    ? `Available after this ${unit} ends`
    : `No data for the previous ${unit}`;
  const comparisonDetail = comparison
    ? [
        comparison.percent,
        `vs ${monthLabel(comparison.previous)}`,
        comparison.partial && "Partial coverage",
      ]
        .filter(Boolean)
        .join(" · ")
    : unavailableComparison;
  const emptyPurchase = summary ? "No purchases" : "—";
  return (
    <StatGrid>
      <StatCard
        title="Net spending"
        tone="featured"
        icon={CircleDollarSign}
        value={money(period.total)}
        detail={monthLabel(month)}
      />
      <StatCard
        title="Daily average"
        icon={CalendarDays}
        value={money(average)}
        detail={
          average == null
            ? "Awaiting spending data"
            : averageDetail + (period.complete ? "" : " · Partial coverage")
        }
      />
      <StatCard
        title="Largest purchase"
        icon={ShoppingBag}
        value={money(largest?.amount)}
        detail={largest ? largest.merchant : emptyPurchase}
      />
      <StatCard
        title="Change vs previous"
        icon={ArrowLeftRight}
        value={money(comparison?.cents)}
        detail={comparisonDetail}
      />
    </StatGrid>
  );
}

/** Start from the dashboard totals while the selected month's detailed queries refresh. */
export function Spending({ state }: { state: SpendingState }) {
  const { months, month, period, summary, params, change, report } = state;
  if (!period || !params) {
    return <Card title="Spending">No reporting periods available.</Card>;
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker
          month={month}
          months={months}
          chooseMonth={(month) => change({ month, category: "", day: "" }, true)}
        />
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {period.start} – {period.end}
          <StatusBadge status={period.complete ? "Complete" : "Partial / unverified"} />
        </div>
      </div>
      {!period.complete && (
        <Alert>
          Coverage is partial or unverified. Totals, daily averages and comparisons use recorded
          transactions only.
        </Alert>
      )}
      {report.isError && (
        <Alert>
          {summary
            ? "Unable to refresh spending. Showing the last available summary."
            : "Spending details could not be loaded."}{" "}
          <button type="button" className="underline" onClick={() => report.refetch()}>
            Retry
          </button>
        </Alert>
      )}
      <SpendingReport
        key={month}
        month={month}
        period={period}
        summary={summary}
        days={state.days}
        params={params}
        change={change}
      />
    </>
  );
}
