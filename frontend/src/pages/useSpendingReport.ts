import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { Dashboard, SpendingSummary as Summary } from "../api/generated";
import {
  getSpendingSummaryOptions,
  getTransactionsOptions,
} from "../api/generated/@tanstack/react-query.gen";
import { transactionColumns } from "../components/TransactionTable";
import { useReturnedPage, useServerTable } from "../components/table/useServerTable";
import type { SpendingState } from "./Spending";
import { selectDay, type TransactionFilter } from "./spendingMetrics";
import type { useUrlFilters } from "./useUrlFilters";

/** The active period and its public URL filters. */
export type SpendingReportProps = {
  period: Dashboard["periods"][string];
  month: string;
  summary?: Summary;
  days: SpendingState["days"];
} & ReturnType<typeof useUrlFilters>;

/** Keep account, merchant and search filters local while querying matching rows and choices. */
export function useSpendingReport({
  month,
  period,
  summary,
  params,
  change,
  days,
}: SpendingReportProps) {
  const [privateFilters, setPrivateFilters] = useState({ merchant: "", account: "", search: "" });
  const day = params?.get("day") ?? "";
  const category = params?.get("category") ?? "";
  // A bookmarked day can be in range before its transaction count is known.
  const validDay = days.some((point) => point.key === day && (!summary || !point.empty));
  const validCategory = Object.hasOwn(period.categories, category);
  useEffect(() => {
    if ((day && !validDay) || (category && !validCategory)) {
      change({ day: validDay ? day : "", category: validCategory ? category : "" });
    }
  }, [day, category, validDay, validCategory, change]);

  const filters = useMemo(
    () => ({
      ...privateFilters,
      day: validDay ? day : "",
      category: validCategory ? category : "",
    }),
    [privateFilters, day, validDay, category, validCategory],
  );
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (!filters.search) {
      return setSearch("");
    }
    const timeout = window.setTimeout(() => setSearch(filters.search), 180);
    return () => window.clearTimeout(timeout);
  }, [filters.search]);
  const searching = filters.search !== search;
  const selection = { period: month, ...filters, search };
  const narrowed = Object.values(filters).some(Boolean);
  const breakdown = useQuery({
    ...getSpendingSummaryOptions({ query: selection }),
    enabled: narrowed && !searching,
    placeholderData: keepPreviousData,
  });
  const updatingChoices =
    narrowed && (searching || breakdown.isPlaceholderData || breakdown.isPending);
  const choices = (narrowed ? breakdown.data : undefined) ?? summary ?? period;
  const { state, query } = useServerTable("transactions", transactionColumns);
  const transactionQuery = { ...selection, ...query };
  const result = useQuery({
    ...getTransactionsOptions({ query: transactionQuery }),
    enabled: !searching,
    placeholderData: keepPreviousData,
  });
  const page = result.data;
  const pending = searching || result.isPlaceholderData || result.isPending;
  useReturnedPage(state, pending ? undefined : page?.page);

  // Wait for the current selection's day matches if the user clicked during a request.
  const [queuedDay, setQueuedDay] = useState("");
  useEffect(() => {
    if (queuedDay && !updatingChoices) {
      const { day, category, merchant } = selectDay(
        breakdown.data?.day_matches[queuedDay],
        filters,
        queuedDay,
      );
      change({ day, category });
      setPrivateFilters((current) => ({ ...current, merchant }));
      setQueuedDay("");
    }
  }, [queuedDay, updatingChoices, breakdown.data, filters, change]);

  /** Restart pagination and queue day selections until the latest matches arrive. */
  function filter(key: keyof TransactionFilter, value: string) {
    state.setPage(1);
    if (key === "day" && value) {
      return setQueuedDay(value);
    }
    setQueuedDay("");
    if (key === "day" || key === "category") {
      change({ [key]: value });
    } else {
      setPrivateFilters((current) => ({ ...current, [key]: value }));
    }
  }

  /** Clear both URL and private filters for the current period. */
  function clear() {
    state.setPage(1);
    setQueuedDay("");
    setPrivateFilters({ merchant: "", account: "", search: "" });
    change({ day: "", category: "" });
  }

  return {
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
  };
}
