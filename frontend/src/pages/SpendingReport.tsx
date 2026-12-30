import { lazy, Suspense } from "react";
import { RankedBarList } from "../components/RankedBarList";
import { ActiveFilters, TransactionFilters } from "../components/TransactionFilters";
import { TransactionTable } from "../components/TransactionTable";
import { Alert, Card } from "../components/ui";
import { money } from "../utils";
import { type SpendingReportProps, useSpendingReport } from "./useSpendingReport";

const AmountBarChart = lazy(() => import("../components/AmountBarChart"));

/** Connect the day chart, category and merchant lists to the same transaction filters. */
export function SpendingReport(props: SpendingReportProps) {
  const { summary, days } = props;
  const {
    filters,
    filter,
    clear,
    choices,
    narrowed,
    breakdown,
    updatingChoices,
    state,
    page,
    pending,
    transactionQuery,
    result,
  } = useSpendingReport(props);
  const { categories, merchants } = choices;
  const chartSpace = <div className="h-48 sm:h-56" aria-hidden />;
  return (
    <>
      <Card
        title="Daily net spending"
        actions={<span className="text-sm text-muted">Select a day to filter transactions</span>}
      >
        <Suspense fallback={chartSpace}>
          {summary ? (
            <AmountBarChart
              points={days}
              label={(key) => key}
              tick={(key) => String(Number(key.slice(-2)))}
              selected={filters.day}
              select={(key) => filter("day", key === filters.day ? "" : key)}
            />
          ) : (
            chartSpace
          )}
        </Suspense>
      </Card>
      {narrowed && breakdown.isError && (
        <Alert>
          Unable to update filter choices.{" "}
          <button type="button" className="underline" onClick={() => breakdown.refetch()}>
            Retry
          </button>
        </Alert>
      )}
      <div
        className="grid gap-4 lg:grid-cols-2"
        aria-busy={updatingChoices}
        inert={updatingChoices}
      >
        <Card title="Spending by category">
          <RankedBarList
            amounts={categories}
            selected={filters.category}
            select={(name) => filter("category", name)}
          />
        </Card>
        <Card title="Top merchants">
          <RankedBarList
            amounts={merchants}
            limit={10}
            selected={filters.merchant}
            select={(name) => filter("merchant", name)}
          />
        </Card>
      </div>
      <Card
        title="Transactions"
        actions={
          <span role="status" className="text-sm text-muted">
            {pending
              ? "Updating…"
              : page &&
                summary && (
                  <>
                    {page.total_count} of {summary.transaction_count} transactions · Net{" "}
                    <strong className="text-ink">{money(page.filtered_net_cents)}</strong>
                  </>
                )}
          </span>
        }
      >
        <TransactionFilters
          accounts={summary?.accounts ?? []}
          days={Object.keys(summary?.daily ?? {})}
          categories={Object.keys(categories)}
          merchants={Object.keys(merchants)}
          filters={filters}
          change={filter}
          clear={clear}
        />
        <ActiveFilters filters={filters} change={filter} />
        {result.isError && (
          <Alert>
            {page
              ? "Unable to refresh transactions. Showing the last available results."
              : "Unable to load transactions."}{" "}
            <button type="button" className="underline" onClick={() => result.refetch()}>
              Retry
            </button>
          </Alert>
        )}
        {(!result.isError || page) && (
          <TransactionTable
            page={page}
            state={state}
            pending={pending}
            query={transactionQuery}
            empty={
              narrowed || summary?.transaction_count
                ? "No matching transactions. Clear filters to see all transactions."
                : "No spending this period."
            }
          />
        )}
      </Card>
    </>
  );
}
