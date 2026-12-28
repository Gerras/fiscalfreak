import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Columns3, type LucideIcon } from 'lucide-react'
import { Select } from '../ui'
import { pageSizes, type TableState } from './useTableState'

export type ReadPage<T> = (page: number, signal: AbortSignal) => Promise<{ items: T[]; total_count: number }>

// Browsers capture beforeprint synchronously. Fetch additional pages only on explicit request.
export function PrintRows<T>({ rows, read, count, display }: {
  rows: T[]
  read: ReadPage<T>
  count: number
  display: (rows?: T[]) => void
}) {
  const [status, setStatus] = useState<'ready' | 'loading' | 'error'>('ready')
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    setStatus('ready')
    return () => request.current?.abort()
  }, [rows])

  async function print() {
    const controller = new AbortController()
    request.current = controller
    setStatus('loading')
    try {
      const all: T[] = []
      for (let page = 1; all.length < count; page++) {
        const data = await read(page, controller.signal)
        if (controller.signal.aborted) return
        if (data.total_count !== count || !data.items.length) throw new Error('Results changed')
        all.push(...data.items)
      }
      flushSync(() => display(all))
      window.print()
      setStatus('ready')
    } catch {
      if (!controller.signal.aborted) setStatus('error')
    } finally {
      display(undefined)
    }
  }

  return (
    <button type="button" className="rounded-lg px-2 py-1.5 text-sm font-medium text-brand hover:bg-paper"
      disabled={status === 'loading'} onClick={print}>
      {status === 'loading' ? 'Preparing…' : status === 'error' ? 'Print failed · Retry' : 'Print all rows'}
    </button>
  )
}

type ColumnOption = {
  id: string
  label: string
  visible: boolean
  toggle: () => void
}

export function ColumnPicker({ label, columns, showAll }: {
  label: string
  columns: ColumnOption[]
  showAll: () => void
}) {
  if (!columns.length) return null
  return (
    <Popover className="print:hidden">
      <PopoverButton aria-label={label + ' columns'}
        className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-brand hover:bg-paper data-open:bg-emerald-50">
        <Columns3 size={16} aria-hidden />Columns
      </PopoverButton>
      <PopoverPanel anchor={{ to: 'bottom end', gap: 6, padding: 10 }}
        className="z-30 w-64 max-w-[calc(100vw-1.25rem)] overflow-y-auto rounded-xl border border-line bg-white p-2 text-sm shadow-lg">
        {columns.map(column => (
          <label key={column.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-paper">
            <input type="checkbox" checked={column.visible} onChange={column.toggle} />
            <span className="wrap-anywhere">{column.label}</span>
          </label>
        ))}
        <button type="button" className="mt-1 w-full rounded-lg border-t border-line px-2 py-2 text-left font-semibold text-brand hover:bg-paper"
          onClick={showAll}>Show all columns</button>
      </PopoverPanel>
    </Popover>
  )
}

export function PageSize({ label, state }: { label: string; state: TableState }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted print:hidden">
      Rows per page
      <Select aria-label={label + ' rows per page'} value={state.pageSize}
        onChange={event => state.setPageSize(Number(event.target.value))}>
        {pageSizes.map(size => <option key={size} value={size}>{size}</option>)}
      </Select>
    </label>
  )
}

function PageButton({ label, icon: Icon, disabled, onClick }: {
  label: string
  icon: LucideIcon
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-brand enabled:hover:bg-paper">
      <Icon size={18} aria-hidden />
    </button>
  )
}

export function Pager({ label, state, count, pending }: {
  label: string
  state: TableState
  count: number
  pending?: boolean
}) {
  const { page, pageSize, setPage } = state
  const pages = Math.ceil(count / pageSize)
  if (pages <= 1) return null
  const first = Math.max(1, Math.min(page - 2, pages - 4))
  const numbers = Array.from({ length: Math.min(5, pages) }, (_, i) => first + i)
  return (
    <nav aria-label={label + ' pagination'} className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm print:hidden">
      <span role="status" className="text-muted">
        {pending ? 'Loading…' : <>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, count)} of {count}</>}
      </span>
      <PageSize label={label} state={state} />
      <div className="flex items-center gap-1">
        <PageButton label="First page" icon={ChevronsLeft} disabled={page === 1 || !!pending} onClick={() => setPage(1)} />
        <PageButton label="Previous page" icon={ChevronLeft} disabled={page === 1 || !!pending} onClick={() => setPage(page - 1)} />
        <span className="px-1 sm:hidden">Page {page} of {pages}</span>
        {numbers.map(number => (
          <button type="button" key={number} aria-current={page === number ? 'page' : undefined} aria-label={'Page ' + number}
            className="hidden size-9 rounded-lg font-medium text-brand hover:bg-paper aria-[current=page]:bg-brand aria-[current=page]:text-white sm:block"
            disabled={pending} onClick={() => setPage(number)}>{number}</button>
        ))}
        <PageButton label="Next page" icon={ChevronRight} disabled={page === pages || !!pending} onClick={() => setPage(page + 1)} />
        <PageButton label="Last page" icon={ChevronsRight} disabled={page === pages || !!pending} onClick={() => setPage(pages)} />
      </div>
    </nav>
  )
}
