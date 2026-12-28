import { X } from 'lucide-react'
import type { SpendingTransaction } from '../api/generated'
import type { TransactionFilter } from '../pages/spendingMetrics'
import { Button, inputClass, Select } from './ui'

type FilterControls = {
  filters: TransactionFilter
  change: (key: keyof TransactionFilter, value: string) => void
  clear: () => void
}

export function ActiveFilters({ filters, change }: Pick<FilterControls, 'filters' | 'change'>) {
  const keys = (['day', 'category', 'merchant', 'account', 'search'] as const).filter(key => filters[key])
  if (!keys.length) return null
  return (
    <div role="group" aria-label="Active filters" className="mb-4 flex flex-wrap items-center gap-2 text-sm print:hidden">
      {keys.map(key => (
        <button key={key} type="button" onClick={() => change(key, '')}
          aria-label={`Remove ${key} filter ${filters[key]}`}
          className="flex max-w-full items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-brand hover:bg-emerald-100">
          <span className="shrink-0 capitalize">{key}</span>
          <span className="truncate font-semibold">{filters[key]}</span>
          <X size={16} className="shrink-0" aria-hidden />
        </button>
      ))}
    </div>
  )
}

export function TransactionFilters({ rows, categories, merchants, filters, change, clear }: FilterControls & {
  rows: SpendingTransaction[]
  categories: string[]
  merchants: string[]
}) {
  return (
    <div className="mb-4 grid grid-cols-2 items-end gap-3 text-sm md:grid-cols-3 xl:grid-cols-6 print:hidden">
      <label className="col-span-2 flex min-w-0 flex-col gap-1 md:col-span-1">
        Search transactions
        <input type="search" className={inputClass} placeholder="Merchant or description"
          value={filters.search} onChange={event => change('search', event.target.value)} />
      </label>
      {(['category', 'merchant', 'account', 'day'] as const).map(key => {
        const values = key === 'category' ? categories : key === 'merchant' ? merchants
          : rows.map(row => key === 'day' ? row.date : row.account)
        // Keep a selection visible if a search or date change removes its matches.
        const options = new Set(values)
        if (filters[key]) options.add(filters[key])
        return (
          <label key={key} className="flex min-w-0 flex-col gap-1">
            <span className="capitalize">{key}</span>
            <Select value={filters[key]} onChange={event => change(key, event.target.value)}>
              <option value="">All {key === 'category' ? 'categories' : key + 's'}</option>
              {[...options].sort().map(value => <option key={value} value={value}>{value}</option>)}
            </Select>
          </label>
        )
      })}
      <Button className="col-span-2 md:col-span-1" onClick={clear} disabled={!Object.values(filters).some(Boolean)}>
        Clear filters
      </Button>
    </div>
  )
}
