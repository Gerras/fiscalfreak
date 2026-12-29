import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getReview, type ReviewItem } from "../api/generated";
import { getReviewOptions } from "../api/generated/@tanstack/react-query.gen";
import { DataTable, type TableColumn } from "../components/table/DataTable";
import { useReturnedPage, useServerTable } from "../components/table/useServerTable";
import { Alert } from "../components/ui";
import { money } from "../utils";

const columns = [
  {
    id: "date",
    header: "Date",
    value: (row) => row.date,
    className: "whitespace-nowrap",
    descFirst: true,
    hideable: false,
  },
  { id: "description", header: "Merchant", value: (row) => row.description, hideable: false },
  {
    id: "amount",
    header: "Amount",
    value: (row) => row.amount,
    numeric: true,
    cell: (row) => money(row.amount),
  },
  { id: "review_reason", header: "Reason", value: (row) => row.review_reason },
] satisfies (TableColumn<ReviewItem> & { id: keyof ReviewItem })[];

/** Fetch review pages only when the review tab is active. */
export function ReviewQueue({ active }: { active: boolean }) {
  const { state, query } = useServerTable("review", columns);
  const result = useQuery({
    ...getReviewOptions({ query }),
    enabled: active,
    placeholderData: keepPreviousData,
  });
  const page = result.data;
  useReturnedPage(state, active && !result.isPlaceholderData ? page?.page : undefined);
  if (!active && !page) {
    return (
      <p className="hidden print:block">Open Review to load the review queue before printing.</p>
    );
  }
  if (result.isError) {
    return (
      <Alert>
        Unable to load the review queue.{" "}
        <button type="button" className="underline" onClick={() => result.refetch()}>
          Retry
        </button>
      </Alert>
    );
  }
  return (
    <DataTable
      id="review"
      label="Needs review"
      columns={columns}
      state={state}
      readPage={async (page, signal) =>
        (await getReview({ query: { ...query, page, page_size: 100 }, signal, throwOnError: true }))
          .data
      }
      rows={page?.items ?? []}
      rowId={(row) => row.id}
      total={page?.total_count ?? 0}
      pending={result.isFetching}
      empty="No transactions need review."
    />
  );
}
