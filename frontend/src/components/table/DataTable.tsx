import type { RowData } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { PrintRows } from "./PrintRows";
import { ColumnPicker, Pager, PageSize } from "./TableControls";
import { type TableColumn, type TableProps, useDataTable } from "./useDataTable";
import { pageSizes, useTableState } from "./useTableState";

export type { TableColumn } from "./useDataTable";

/** Align numeric cells and keep pinned columns visible on narrow screens. */
function columnClass<T>(column: TableColumn<T>, header: boolean, fixed: boolean) {
  const align = column.center ? "text-center" : "text-left";
  const alignment = column.numeric ? "text-right whitespace-nowrap" : align;
  const rightPin = column.pin === "right" ? "sticky right-0 border-l border-line" : "";
  const pin = column.pin === "left" ? "sticky left-0 max-w-44 font-medium sm:max-w-xs" : rightPin;
  const style = header
    ? "sticky top-0 border-b border-line bg-paper text-xs font-semibold text-muted " +
      (pin ? "z-10" : "z-1")
    : "border-b border-line bg-white align-top group-last/row:border-none group-hover/row:bg-paper";
  const styles = header ? column.headerClassName : column.cellClassName;
  return [fixed ? "" : style, alignment, pin, column.className, styles].join(" ");
}

/** Fixed and server tables supply their own pagination state. */
export function DataTable<T extends RowData>(props: TableProps<T>) {
  if (props.state || props.fixed) {
    return <TableContent {...props} />;
  }
  return <ClientTable {...props} />;
}

/** Read client-side table controls from the current URL. */
function ClientTable<T extends RowData>(props: TableProps<T>) {
  const state = useTableState(
    props.id,
    props.columns.filter((column) => column.sortable !== false).map((column) => column.id),
  );
  return <TableContent {...props} state={state} />;
}

/** Display the current page and expose the controls available for this table. */
function TableContent<T extends RowData>(props: TableProps<T>) {
  const {
    label,
    rows,
    columns,
    state,
    pending,
    readPage,
    empty,
    fixed = false,
    tableClassName,
    headId,
    bodyId,
    rowProps,
  } = props;
  const {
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
  } = useDataTable(props);
  const sort = state?.sort;
  const compact = columns.some((column) => column.pin === "right");
  const cellPadding = compact ? "px-1.5 py-3 sm:px-3" : "px-3 py-3";
  const padding = fixed ? "" : cellPadding;
  if (rows.length === 0 && !pending) {
    return <p className="py-4 text-sm text-muted">{empty ?? "No entries to show."}</p>;
  }

  return (
    <>
      {state && (
        <div className="mb-2 flex flex-wrap items-center justify-end gap-2 print:hidden">
          {hiddenSort && (
            <button
              type="button"
              onClick={() => state.setSort(undefined)}
              className="mr-auto text-sm text-brand hover:underline"
            >
              Sorted by {hiddenSort.label} {sort?.desc ? "↓" : "↑"} · Reset sort
            </button>
          )}
          {readPage && pages > 1 && !pending && (
            <PrintRows read={readPage} count={count} display={setPrintRows} rows={rows} />
          )}
          {pages === 1 && count > pageSizes[0] && <PageSize label={label} state={state} />}
          <ColumnPicker
            label={label}
            columns={options}
            showAll={() => table.toggleAllColumnsVisible(true)}
          />
        </div>
      )}
      {server && pages > 1 && !printRows && (
        <p className="hidden print:block">
          Page {page} of {pages} · {count} matching rows
        </p>
      )}
      <section
        ref={scroll}
        className={fixed ? "overflow-x-auto" : "max-h-[60vh] max-w-full overflow-auto"}
        aria-label={label}
        aria-busy={pending}
        tabIndex={fixed ? undefined : 0}
      >
        <table
          aria-label={label}
          className={
            "w-full text-sm " +
            (fixed ? "" : "border-separate border-spacing-0 ") +
            (tableClassName ?? "")
          }
        >
          <thead id={headId}>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map(({ column }) => {
                  const definition = byId[column.id];
                  const direction = column.getIsSorted();
                  const sortDirection = direction === "asc" ? "ascending" : "descending";
                  const SortIcon = direction === "asc" ? ArrowUp : ArrowDown;
                  const Icon = direction ? SortIcon : ArrowUpDown;
                  return (
                    <th
                      key={column.id}
                      scope="col"
                      className={`${padding} ${columnClass(definition, true, fixed)}`}
                      aria-sort={direction ? sortDirection : undefined}
                    >
                      {column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={column.getToggleSortingHandler()}
                          className={
                            "print-visible inline-flex items-center gap-1 whitespace-nowrap hover:text-brand " +
                            (direction ? "text-brand" : "")
                          }
                        >
                          {definition.header}
                          <Icon size={14} aria-hidden className="print:hidden" />
                        </button>
                      ) : (
                        definition.header
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody id={bodyId}>
            {visibleRows.map((row) => {
              const props = rowProps?.(row.original);
              return (
                <tr key={row.id} {...props} className={`group/row ${props?.className ?? ""}`}>
                  {row.getVisibleCells().map((cell) => {
                    const column = byId[cell.column.id];
                    const content = column.cell
                      ? column.cell(row.original)
                      : column.value(row.original);
                    const className = `${padding} ${columnClass(column, false, fixed)}`;
                    return column.rowHeader ? (
                      <th key={column.id} scope="row" className={className}>
                        {content}
                      </th>
                    ) : (
                      <td key={column.id} className={className}>
                        {content}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {pending && rows.length === 0 && (
          <p role="status" className="py-4 text-sm text-muted">
            Loading…
          </p>
        )}
      </section>
      {state && <Pager label={label} state={{ ...state, page }} count={count} pending={pending} />}
    </>
  );
}
