import { useCallback, useContext, useState, useSyncExternalStore } from "react";
import { DemoMode } from "../../setup/Demo";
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

/** Keep preview table sizes in memory and share household preferences only in live reports. */
export function useTableState(id: string, columns: string[], initial?: TableSort): TableState {
  const demo = useContext(DemoMode);
  const key = `fiscalfreak.table.${id}.size`;
  const [pageSize, changeSize] = useState<number>(() => (demo ? 25 : readSize(key)));
  const [demoSearch, setDemoSearch] = useState("");
  const liveSearch = useSyncExternalStore(subscribe, () => window.location.search);
  const search = demo ? demoSearch : liveSearch;
  const { page, sort } = readTableParams(search, id, columns, initial);

  const update = useCallback(
    (page: number, sort?: string) => {
      const params = new URLSearchParams(demo ? demoSearch : window.location.search);
      const prefix = `t.${id}.`;
      if (page > 1) {
        params.set(`${prefix}page`, String(page));
      } else {
        params.delete(`${prefix}page`);
      }
      if (sort !== undefined) {
        if (sort) {
          params.set(`${prefix}sort`, sort);
        } else {
          params.delete(`${prefix}sort`);
        }
      }
      if (demo) {
        setDemoSearch(params.toString());
        return;
      }
      const url = new URL(window.location.href);
      url.search = params.toString();
      if (url.href === window.location.href) {
        return;
      }
      window.history.replaceState(window.history.state, "", url);
      window.dispatchEvent(new Event("tablechange"));
    },
    [demo, demoSearch, id],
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
      if (demo) {
        return;
      }
      try {
        localStorage.setItem(key, String(size));
      } catch {
        /* Storage may be unavailable. */
      }
    },
    [demo, key, update],
  );
  return { page, pageSize, sort, setPage, setPageSize, setSort };
}
