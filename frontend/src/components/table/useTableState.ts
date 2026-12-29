import { useCallback, useState, useSyncExternalStore } from "react";
import { pageSizes, readTableParams, type TableSort } from "./tableParams";

export { pageSizes };
export type TableState = {
  page: number;
  pageSize: number;
  sort?: TableSort;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  setSort: (sort?: TableSort) => void;
};

function subscribe(refresh: () => void) {
  window.addEventListener("popstate", refresh);
  window.addEventListener("tablechange", refresh);
  return () => {
    window.removeEventListener("popstate", refresh);
    window.removeEventListener("tablechange", refresh);
  };
}

function readSize(key: string) {
  try {
    const stored = Number(localStorage.getItem(key));
    return pageSizes.find((size) => size === stored) ?? 25;
  } catch {
    return 25;
  }
}

export function useTableState(id: string, columns: string[], initial?: TableSort): TableState {
  const key = `fiscalfreak.table.${id}.size`;
  const [pageSize, changeSize] = useState<number>(() => readSize(key));
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  const { page, sort } = readTableParams(search, id, columns, initial);

  const update = useCallback(
    (page: number, sort?: string) => {
      const url = new URL(window.location.href);
      const prefix = `t.${id}.`;
      if (page > 1) {
        url.searchParams.set(`${prefix}page`, String(page));
      } else {
        url.searchParams.delete(`${prefix}page`);
      }
      if (sort !== undefined) {
        if (sort) {
          url.searchParams.set(`${prefix}sort`, sort);
        } else {
          url.searchParams.delete(`${prefix}sort`);
        }
      }
      if (url.href === window.location.href) {
        return;
      }
      window.history.replaceState(window.history.state, "", url);
      window.dispatchEvent(new Event("tablechange"));
    },
    [id],
  );

  const setPage = useCallback((page: number) => update(page), [update]);
  const setSort = useCallback(
    (sort?: TableSort) => {
      update(1, sort ? (sort.desc ? "-" : "") + sort.id : "");
    },
    [update],
  );
  const setPageSize = useCallback(
    (size: number) => {
      if (!pageSizes.some((option) => option === size)) {
        return;
      }
      changeSize(size);
      update(1);
      try {
        localStorage.setItem(key, String(size));
      } catch {
        /* Storage may be unavailable. */
      }
    },
    [key, update],
  );
  return { page, pageSize, sort, setPage, setPageSize, setSort };
}
