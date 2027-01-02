import { useQuery } from "@tanstack/react-query";
import { type Ref, useImperativeHandle, useState } from "react";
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
  { id: "account", header: "Account", value: (row) => row.account },
  { id: "description", header: "Description", value: (row) => row.description, hideable: false },
  {
    id: "amount",
    header: "Amount",
    value: (row) => row.amount,
    numeric: true,
    cell: (row) => money(row.amount),
  },
  { id: "review_reason", header: "Reason", value: (row) => row.review_reason },
] satisfies (TableColumn<ReviewItem> & { id: keyof ReviewItem })[];

/** Fetch only on the active tab and let the import action open Needs attention on page one. */
export function ReviewQueue({ active, ref }: { active: boolean; ref?: Ref<() => void> }) {
  const [queue, setQueue] = useState<"attention" | "pending">("attention");
  const { state, query: paging } = useServerTable("review", columns);
  useImperativeHandle(
    ref,
    () => () => {
      setQueue("attention");
      state.setPage(1);
    },
    [state.setPage],
  );
  const query = { ...paging, queue };
  const result = useQuery({
    ...getReviewOptions({ query }),
    enabled: active,
    placeholderData: (data, previous) =>
      previous?.queryKey[0].query?.queue === queue ? data : undefined,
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
  const label = queue === "attention" ? "Needs attention" : "Pending";
  return (
    <>
      <fieldset aria-label="Review queue" className="mb-3 flex gap-2 print:hidden">
        {(["attention", "pending"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={queue === key}
            className="rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-emerald-50 aria-pressed:bg-brand aria-pressed:text-white"
            onClick={() => {
              setQueue(key);
              state.setPage(1);
            }}
          >
            {key === "attention" ? "Needs attention" : "Pending"}
            {page && ` (${key === "attention" ? page.attention_count : page.pending_count})`}
          </button>
        ))}
      </fieldset>
      <p className="hidden font-semibold print:block">{label}</p>
      {queue === "pending" && (
        <p className="mb-3 text-sm text-muted">
          Pending transactions are excluded from spending by default until they post.
        </p>
      )}
      <DataTable
        key={queue}
        id="review"
        label={label}
        columns={columns}
        state={state}
        readPage={async (page, signal) =>
          (
            await getReview({
              query: { ...query, page, page_size: 100 },
              signal,
              throwOnError: true,
            })
          ).data
        }
        rows={page?.items ?? []}
        rowId={(row) => row.id}
        total={page?.total_count ?? 0}
        pending={result.isFetching}
        empty={
          queue === "attention"
            ? "All caught up. No transactions need review."
            : "No pending transactions."
        }
      />
    </>
  );
}
