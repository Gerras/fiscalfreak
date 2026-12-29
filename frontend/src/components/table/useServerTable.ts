import { useEffect } from "react";
import { type TableState, useTableState } from "./useTableState";

/** Both server tables default to the newest charges first. */
export function useServerTable<T extends string>(id: string, columns: readonly { id: T }[]) {
  const state = useTableState(
    id,
    columns.map((column) => column.id),
    { id: "date", desc: true },
  );
  return {
    state,
    query: {
      page: state.page,
      page_size: state.pageSize,
      sort_by: columns.find((column) => column.id === state.sort?.id)?.id,
      sort_direction: state.sort?.desc ? ("desc" as const) : ("asc" as const),
    },
  };
}

/** The server clamps bookmarks that point past the last page after an intake. */
export function useReturnedPage({ page, setPage }: TableState, returned?: number) {
  useEffect(() => {
    if (returned && returned !== page) {
      setPage(returned);
    }
  }, [returned, page, setPage]);
}
