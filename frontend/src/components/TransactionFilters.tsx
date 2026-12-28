import type { SpendingTransaction } from '../api/generated'
import type { TransactionFilter } from '../pages/spendingMetrics'
import { Button, inputClass } from './ui'

export function TransactionFilters({ rows, filters, change, clear }: {
  rows: SpendingTransaction[]
  filters: TransactionFilter
  change: (key: keyof TransactionFilter, value: string) => void
  clear: () => void
}) {
  return (
    <div className="mb-4 grid grid-cols-2 items-end gap-3 text-sm md:grid-cols-3 xl:grid-cols-6 print:hidden">
      <label className="col-span-2 flex min-w-0 flex-col gap-1 md:col-span-1">
        Search transactions
        <input type="search" className={inputClass} placeholder="Merchant or description"
          value={filters.search} onChange={event => change('search', event.target.value)} />
      </label>
      {(['category', 'merchant', 'account', 'day'] as const).map(key => {
        const options = [...new Set(rows.map(row => key === 'day' ? row.date : row[key]))].sort()
        return (
          <label key={key} className="flex min-w-0 flex-col gap-1">
            <span className="capitalize">{key}</span>
            <select className={inputClass} value={filters[key]} onChange={event => change(key, event.target.value)}>
              <option value="">All {key === 'category' ? 'categories' : key + 's'}</option>
              {options.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        )
      })}
      <Button className="col-span-2 md:col-span-1" onClick={clear} disabled={!Object.values(filters).some(Boolean)}>
        Clear filters
      </Button>
    </div>
  )
}
