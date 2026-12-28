import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Save, Undo2, type LucideIcon } from 'lucide-react'
import { display } from '../utils'

export function Card({ title, actions, children }: {
  title: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-white p-4 shadow-xs sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

const statColors = {
  featured: 'bg-white/15 text-white',
  default: 'bg-emerald-50 text-brand',
  budget: 'bg-blue-50 text-blue-700',
  review: 'bg-amber-50 text-amber-800',
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>
}

export function StatCard({ title, value, detail, icon: Icon, tone = 'default' }: {
  title: string
  value: string
  detail: string
  icon: LucideIcon
  tone?: keyof typeof statColors
}) {
  const featured = tone === 'featured'
  return (
    <article className={`min-w-0 rounded-2xl border p-3 shadow-xs sm:p-5 ${featured
      ? 'border-brand bg-brand text-white' : 'border-line bg-white'}`}>
      <div className={`flex items-center justify-between gap-1 text-xs font-medium sm:text-sm ${featured ? 'text-emerald-50' : 'text-muted'}`}>
        {title}
        <span className={`hidden rounded-lg p-2 sm:block ${statColors[tone]}`}>
          <Icon size={17} aria-hidden />
        </span>
      </div>
      <strong className="my-1 block text-xl font-semibold tracking-tight wrap-anywhere sm:text-2xl xl:text-3xl">
        {value}
      </strong>
      <p className={`text-xs wrap-anywhere ${featured ? 'text-emerald-50' : 'text-muted'}`}>{detail}</p>
    </article>
  )
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
      <AlertTriangle className="mt-0.5 shrink-0" size={16} aria-hidden />
      <div>{children}</div>
    </div>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const color = ['active', 'paid', 'complete'].includes(status.toLowerCase())
    ? 'bg-emerald-50 text-emerald-800'
    : ['cancelled', 'one-time'].includes(status.toLowerCase())
      ? 'bg-slate-100 text-slate-700'
      : 'bg-amber-50 text-amber-900'
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${color}`}>{status}</span>
}

export function Details({ title, description, children }: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <details className="group min-w-0 rounded-2xl border border-line bg-white p-4 shadow-xs sm:p-5">
      <summary className="flex list-none items-center justify-between gap-2 font-semibold">
        <span>
          {title}
          {description && <span className="mt-1 block text-sm font-normal leading-relaxed text-muted">{description}</span>}
        </span>
        <ChevronDown size={18} className="shrink-0 text-brand transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  )
}

export function DataTable({ headers, rows, numeric = [], sticky = false, stickyLast = false, rowKeys, sort }: {
  headers: string[]
  rows: ReactNode[][]
  numeric?: number[]
  sticky?: boolean
  stickyLast?: boolean
  rowKeys?: string[]
  sort?: {
    column: number
    direction: 'ascending' | 'descending'
    change: (column: number) => void
  }
}) {
  if (!rows.length) return <p className="py-4 text-sm text-muted">No entries to show.</p>
  const fixed = (index: number) => (sticky && index === 0) || (stickyLast && index === headers.length - 1)
  const columnClass = (index: number) => [
    stickyLast ? 'px-1.5 py-3 sm:px-3' : 'px-3 py-3',
    numeric.includes(index) ? 'text-right whitespace-nowrap' : 'text-left',
    sticky && !index ? 'sticky left-0 max-w-44 font-medium sm:max-w-xs' : '',
    stickyLast && index === headers.length - 1 ? 'sticky right-0 border-l border-line' : '',
  ].join(' ')
  return (
    <div className="max-h-[60vh] max-w-full overflow-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>{headers.map((header, i) => {
            const direction = sort?.column === i ? sort.direction : undefined
            const Icon = direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowUpDown
            return (
              <th key={header} scope="col" aria-sort={direction} className={`${columnClass(i)} sticky top-0 ${fixed(i) ? 'z-10' : 'z-1'} border-b border-line bg-paper text-xs font-semibold text-muted`}>
                {sort ? (
                  <button type="button" onClick={() => sort.change(i)}
                    className={`print-visible inline-flex items-center gap-1 whitespace-nowrap hover:text-brand ${direction ? 'text-brand' : ''}`}>
                    {header}<Icon size={14} aria-hidden className="print:hidden" />
                  </button>
                ) : header}
              </th>
            )
          })}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKeys?.[index] ?? index} className="group/row">
              {row.map((cell, i) => (
                <td key={i} className={`${columnClass(i)} border-b border-line bg-white align-top group-last/row:border-none group-hover/row:bg-paper`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export const inputClass = 'min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm enabled:hover:border-emerald-700 disabled:opacity-60'

export function Select({ className = '', ...props }: ComponentProps<'select'>) {
  return (
    <span className="relative flex min-w-0 items-center">
      <select className={`${inputClass} w-full appearance-none truncate pr-9 forced-colors:appearance-auto ${className}`} {...props} />
      <ChevronDown aria-hidden size={16} className="pointer-events-none absolute right-3 text-muted forced-colors:hidden" />
    </span>
  )
}

export function Button({ primary, className = '', ...props }: ComponentProps<'button'> & { primary?: boolean }) {
  const variant = primary ? 'bg-brand text-white enabled:hover:bg-emerald-900' : 'bg-white text-brand border border-line enabled:hover:bg-emerald-50'
  return <button type="button" className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${variant} ${className}`} {...props} />
}

export function SaveBar({ dirty, saving, saved, invalid, error, undo, save, id }: {
  dirty: boolean
  saving: boolean
  saved: boolean
  invalid: boolean
  error?: string
  undo: () => void
  save?: () => void
  id: 'plan' | 'savings'
}) {
  useEffect(() => {
    if (!dirty && !invalid) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, invalid])
  const status = saving ? 'Saving…' : invalid ? 'Check entries' : dirty ? 'Unsaved edits' : saved ? 'Saved on PC' : ''
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span id={id + '-status'} role="status" className="text-sm text-muted">{status}</span>
      <Button id={id === 'plan' ? 'undo-plan' : 'savings-undo'} disabled={saving || (!dirty && !invalid)} onClick={undo}>
        <Undo2 size={15} aria-hidden />Undo edits
      </Button>
      <Button id={id === 'plan' ? 'save-plan' : 'savings-save'} primary type={save ? 'button' : 'submit'}
        disabled={saving || invalid || !dirty} onClick={save}>
        <Save size={15} aria-hidden />Save on PC
      </Button>
      {error && <Alert>{error}</Alert>}
    </div>
  )
}

export function CurrencyInput({ value, change, invalid, ...props }: {
  value: number | null
  change: (cents: number | null) => void
  invalid: (invalid: boolean) => void
} & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="number"
      inputMode="decimal"
      step="0.01"
      min={0}
      max={10000000000}
      placeholder="—"
      {...props}
      value={draft ?? display(value)}
      onChange={event => {
        const input = event.currentTarget
        setDraft(input.value)
        invalid(!input.validity.valid)
        if (input.validity.valid) change(input.value === '' ? null : Math.round(input.valueAsNumber * 100))
      }}
      onBlur={() => {
        setDraft(null)
        invalid(false)
      }}
    />
  )
}
