import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import {
  columnPinningFeature, columnVisibilityFeature, createPaginatedRowModel, createSortedRowModel,
  functionalUpdate, rowPaginationFeature, rowSortingFeature, sortFn_alphanumeric, sortFn_basic,
  tableFeatures, useTable, type ColumnDef, type ColumnVisibilityState, type RowData,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { ColumnPicker, Pager, PageSize, PrintRows, type ReadPage } from './TableControls'
import { pageSizes, useTableState, type TableState } from './useTableState'

const features = tableFeatures({
  columnPinningFeature,
  columnVisibilityFeature,
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
})

export type TableColumn<T> = {
  id: string
  header: string
  value: (row: T) => string | number | null | undefined
  cell?: (row: T) => ReactNode
  numeric?: boolean
  center?: boolean
  pin?: 'left' | 'right'
  hideable?: boolean
  sortable?: boolean
  descFirst?: boolean
  rowHeader?: boolean
  className?: string
  headerClassName?: string
  cellClassName?: string
}

type TableProps<T> = {
  id: string
  label: string
  rows: T[]
  columns: TableColumn<T>[]
  rowId?: (row: T) => string
  state?: TableState
  total?: number
  pending?: boolean
  readPage?: ReadPage<T>
  empty?: ReactNode
  fixed?: boolean
  tableClassName?: string
  headId?: string
  bodyId?: string
  rowProps?: (row: T) => { className?: string; 'data-month'?: string }
}

function readVisibility(key: string, ids: string[]): ColumnVisibilityState {
  try {
    const hidden: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(hidden)) return Object.fromEntries(ids.filter(id => hidden.includes(id)).map(id => [id, false]))
  } catch { /* Storage may be unavailable or malformed. */ }
  return {}
}

function usePrintRows(enabled: boolean) {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (!enabled) return
    const media = window.matchMedia('print')
    const change = () => setPrinting(media.matches)
    // Commit the full row model before the browser captures the print layout.
    const beforePrint = () => flushSync(() => setPrinting(true))
    const afterPrint = () => setPrinting(false)
    media.addEventListener('change', change)
    window.addEventListener('beforeprint', beforePrint)
    window.addEventListener('afterprint', afterPrint)
    change()
    return () => {
      media.removeEventListener('change', change)
      window.removeEventListener('beforeprint', beforePrint)
      window.removeEventListener('afterprint', afterPrint)
    }
  }, [enabled])
  return enabled && printing
}

function columnClass<T>(column: TableColumn<T>, header: boolean, fixed: boolean) {
  const align = column.numeric ? 'text-right whitespace-nowrap' : column.center ? 'text-center' : 'text-left'
  const pin = column.pin === 'left' ? 'sticky left-0 max-w-44 font-medium sm:max-w-xs'
    : column.pin === 'right' ? 'sticky right-0 border-l border-line' : ''
  const style = header
    ? 'sticky top-0 border-b border-line bg-paper text-xs font-semibold text-muted ' + (pin ? 'z-10' : 'z-1')
    : 'border-b border-line bg-white align-top group-last/row:border-none group-hover/row:bg-paper'
  const styles = header ? column.headerClassName : column.cellClassName
  return [fixed ? '' : style, align, pin, column.className, styles].join(' ')
}

export function DataTable<T extends RowData>(props: TableProps<T>) {
  if (props.state || props.fixed) return <TableContent {...props} />
  return <ClientTable {...props} />
}

function ClientTable<T extends RowData>(props: TableProps<T>) {
  const state = useTableState(props.id, props.columns.filter(column => column.sortable !== false).map(column => column.id))
  return <TableContent {...props} state={state} />
}

function TableContent<T extends RowData>({
  id, label, rows, columns, rowId, state, total, pending, readPage, empty, fixed = false,
  tableClassName, headId, bodyId, rowProps,
}: TableProps<T>) {
  const key = `fiscalfreak.table.${id}.hidden`
  const [hidden, setHidden] = useState(() => fixed ? {} : readVisibility(key,
    columns.filter(column => column.hideable ?? !column.pin).map(column => column.id)))
  const scroll = useRef<HTMLDivElement>(null)
  const count = total ?? rows.length
  const pageSize = state?.pageSize ?? Math.max(1, rows.length)
  const pages = Math.max(1, Math.ceil(count / pageSize))
  const page = Math.min(state?.page ?? 1, pages)
  const sort = state?.sort
  const server = total !== undefined
  const printAll = usePrintRows(!server && pages > 1)
  const [printRows, setPrintRows] = useState<T[]>()

  useEffect(() => {
    if (!server && state && page !== state.page) state.setPage(page)
  }, [server, state, page])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [page, pageSize, sort?.id, sort?.desc])

  const definitions = columns.map((column): ColumnDef<typeof features, T> => ({
    id: column.id,
    header: column.header,
    accessorFn: row => column.value(row) ?? undefined,
    sortFn: column.numeric ? sortFn_basic : sortFn_alphanumeric,
    sortUndefined: 'last',
    sortDescFirst: column.descFirst ?? column.numeric ?? false,
    enableSorting: !fixed && column.sortable !== false,
    enableHiding: !fixed && (column.hideable ?? !column.pin),
  }))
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
        start: columns.filter(column => column.pin === 'left').map(column => column.id),
        end: columns.filter(column => column.pin === 'right').map(column => column.id),
      },
    },
    state: {
      pagination: { pageIndex: page - 1, pageSize },
      sorting: sort ? [sort] : [],
      columnVisibility: hidden,
    },
    onSortingChange: update => state?.setSort(functionalUpdate(update, sort ? [sort] : [])[0]),
    onColumnVisibilityChange: update => {
      const next = functionalUpdate(update, hidden)
      setHidden(next)
      try {
        localStorage.setItem(key, JSON.stringify(Object.keys(next).filter(id => !next[id])))
      } catch { /* Keep the current selection in memory. */ }
    },
  })
  const visibleRows = printAll ? table.getPrePaginatedRowModel().rows : table.getRowModel().rows
  const byId = new Map(columns.map(column => [column.id, column]))
  const options = table.getAllLeafColumns().filter(column => column.getCanHide()).map(column => ({
    id: column.id,
    label: byId.get(column.id)!.header,
    visible: column.getIsVisible(),
    toggle: () => column.toggleVisibility(),
  }))
  const hiddenSort = options.find(option => !option.visible && option.id === sort?.id)
  const compact = columns.some(column => column.pin === 'right')
  const padding = fixed ? '' : compact ? 'px-1.5 py-3 sm:px-3' : 'px-3 py-3'
  if (!rows.length && !pending) return <p className="py-4 text-sm text-muted">{empty ?? 'No entries to show.'}</p>

  return (
    <>
      {state && (
        <div className="mb-2 flex flex-wrap items-center justify-end gap-2 print:hidden">
          {hiddenSort && (
            <button type="button" onClick={() => state.setSort(undefined)} className="mr-auto text-sm text-brand hover:underline">
              Sorted by {hiddenSort.label} {sort?.desc ? '↓' : '↑'} · Reset sort
            </button>
          )}
          {readPage && pages > 1 && !pending &&
            <PrintRows read={readPage} count={count} display={setPrintRows} rows={rows} />}
          {pages === 1 && count > pageSizes[0] && <PageSize label={label} state={state} />}
          <ColumnPicker label={label} columns={options} showAll={() => table.toggleAllColumnsVisible(true)} />
        </div>
      )}
      {server && pages > 1 && !printRows && <p className="hidden print:block">Page {page} of {pages} · {count} matching rows</p>}
      <div ref={scroll} className={fixed ? 'overflow-x-auto' : 'max-h-[60vh] max-w-full overflow-auto'}
        role="region" aria-label={label} aria-busy={pending} tabIndex={fixed ? undefined : 0}>
        <table aria-label={label} className={'w-full text-sm ' + (fixed ? '' : 'border-separate border-spacing-0 ') + (tableClassName ?? '')}>
          <thead id={headId}>
            {table.getHeaderGroups().map(group => (
              <tr key={group.id}>
                {group.headers.map(({ column }) => {
                  const definition = byId.get(column.id)!
                  const direction = column.getIsSorted()
                  const Icon = direction === 'asc' ? ArrowUp : direction === 'desc' ? ArrowDown : ArrowUpDown
                  return (
                    <th key={column.id} scope="col" className={padding + ' ' + columnClass(definition, true, fixed)}
                      aria-sort={direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : undefined}>
                      {column.getCanSort() ? (
                        <button type="button" onClick={column.getToggleSortingHandler()}
                          className={'print-visible inline-flex items-center gap-1 whitespace-nowrap hover:text-brand ' + (direction ? 'text-brand' : '')}>
                          {definition.header}<Icon size={14} aria-hidden className="print:hidden" />
                        </button>
                      ) : definition.header}
                    </th>
                  )
                })}
              </tr>
            ))}
          </thead>
          <tbody id={bodyId}>
            {visibleRows.map(row => {
              const props = rowProps?.(row.original)
              return (
                <tr key={row.id} {...props} className={'group/row ' + (props?.className ?? '')}>
                  {row.getVisibleCells().map(cell => {
                    const column = byId.get(cell.column.id)!
                    const content = column.cell ? column.cell(row.original) : column.value(row.original)
                    const className = padding + ' ' + columnClass(column, false, fixed)
                    return column.rowHeader
                      ? <th key={column.id} scope="row" className={className}>{content}</th>
                      : <td key={column.id} className={className}>{content}</td>
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
        {pending && !rows.length && <p role="status" className="py-4 text-sm text-muted">Loading…</p>}
      </div>
      {state && <Pager label={label} state={{ ...state, page }} count={count} pending={pending} />}
    </>
  )
}
