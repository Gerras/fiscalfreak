import {
  type ColumnDef,
  type ColumnVisibilityState,
  columnPinningFeature,
  columnVisibilityFeature,
  createPaginatedRowModel,
  createSortedRowModel,
  functionalUpdate,
  type RowData,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { DemoMode } from "../../setup/Demo";
import { type ReadPage, usePrintRows } from "./PrintRows";
import type { TableState } from "./useTableState";

const features = tableFeatures({
  columnPinningFeature,
  columnVisibilityFeature,
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});

/** A column provides raw values for sorting and optional custom cells for display. */
export type TableColumn<T> = {
  id: string;
  header: string;
  value: (row: T) => string | number | null | undefined;
  cell?: (row: T) => ReactNode;
  numeric?: boolean;
  center?: boolean;
  pin?: "left" | "right";
  hideable?: boolean;
  sortable?: boolean;
  descFirst?: boolean;
  rowHeader?: boolean;
  className?: string;
  headerClassName?: string;
  cellClassName?: string;
};

/** Shared inputs for fixed, client-paginated and server-paginated tables. */
export type TableProps<T> = {
  id: string;
  label: string;
  rows: T[];
  columns: TableColumn<T>[];
  rowId?: (row: T) => string;
  state?: TableState;
  total?: number;
  pending?: boolean;
  readPage?: ReadPage<T>;
  empty?: ReactNode;
  fixed?: boolean;
  tableClassName?: string;
  headId?: string;
  bodyId?: string;
  rowProps?: (row: T) => { className?: string; "data-month"?: string };
};

/** Restore only hideable columns that still exist in the table. */
function readVisibility(key: string, ids: string[]): ColumnVisibilityState {
  try {
    const hidden: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(hidden)) {
      return Object.fromEntries(ids.filter((id) => hidden.includes(id)).map((id) => [id, false]));
    }
  } catch {
    /* Storage may be unavailable or malformed. */
  }
  return {};
}

/** Coordinate pagination, column preferences and print rows with the TanStack model. */
export function useDataTable<T extends RowData>({
  id,
  rows,
  columns,
  rowId,
  state,
  total,
  fixed = false,
}: TableProps<T>) {
  const key = `fiscalfreak.table.${id}.hidden`;
  const demo = useContext(DemoMode);
  const [hidden, setHidden] = useState(() =>
    fixed || demo
      ? {}
      : readVisibility(
          key,
          columns.filter((column) => column.hideable ?? !column.pin).map((column) => column.id),
        ),
  );
  const scroll = useRef<HTMLElement>(null);
  const previousPage = useRef<string | undefined>(undefined);
  const count = total ?? rows.length;
  const pageSize = state?.pageSize ?? Math.max(1, rows.length);
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.min(state?.page ?? 1, pages);
  const sort = state?.sort;
  const server = total !== undefined;
  const printAll = usePrintRows(!server && pages > 1);
  const [printRows, setPrintRows] = useState<T[]>();

  useEffect(() => {
    if (!server && state && page !== state.page) {
      state.setPage(page);
    }
  }, [server, state, page]);
  useEffect(() => {
    const currentPage = JSON.stringify([page, pageSize, sort?.id, sort?.desc]);
    if (scroll.current && previousPage.current !== currentPage) {
      scroll.current.scrollTop = 0;
      previousPage.current = currentPage;
    }
  }, [page, pageSize, sort?.id, sort?.desc]);

  const definitions = columns.map(
    (column): ColumnDef<typeof features, T> => ({
      id: column.id,
      header: column.header,
      accessorFn: (row) => column.value(row) ?? undefined,
      sortFn: column.numeric ? sortFn_basic : sortFn_alphanumeric,
      sortUndefined: "last",
      sortDescFirst: column.descFirst ?? column.numeric ?? false,
      enableSorting: !fixed && column.sortable !== false,
      enableHiding: !fixed && (column.hideable ?? !column.pin),
    }),
  );
  const table = useTable({
    features,
    data: printRows ?? rows,
    columns: definitions,
    getRowId: rowId,
    manualSorting: server,
    manualPagination: server || fixed,
    rowCount: count,
    enableMultiSort: false,
    enableSortingRemoval: false,
    autoResetPageIndex: false,
    initialState: {
      columnPinning: {
        start: columns.filter((column) => column.pin === "left").map((column) => column.id),
        end: columns.filter((column) => column.pin === "right").map((column) => column.id),
      },
    },
    state: {
      pagination: { pageIndex: page - 1, pageSize },
      sorting: sort ? [sort] : [],
      columnVisibility: hidden,
    },
    onSortingChange: (update) => state?.setSort(functionalUpdate(update, sort ? [sort] : [])[0]),
    onColumnVisibilityChange: (update) => {
      const next = functionalUpdate(update, hidden);
      setHidden(next);
      if (demo) {
        return;
      }
      try {
        localStorage.setItem(key, JSON.stringify(Object.keys(next).filter((id) => !next[id])));
      } catch {
        /* Keep the current selection in memory. */
      }
    },
  });
  const visibleRows = printAll ? table.getPrePaginatedRowModel().rows : table.getRowModel().rows;
  const byId = Object.fromEntries(columns.map((column) => [column.id, column]));
  const options = table
    .getAllLeafColumns()
    .filter((column) => column.getCanHide())
    .map((column) => ({
      id: column.id,
      label: byId[column.id].header,
      visible: column.getIsVisible(),
      toggle: () => column.toggleVisibility(),
    }));
  const hiddenSort = options.find((option) => !option.visible && option.id === sort?.id);

  return {
    table,
    visibleRows,
    byId,
    options,
    hiddenSort,
    scroll,
    page,
    pages,
    count,
    server,
    printRows,
    setPrintRows,
  };
}
