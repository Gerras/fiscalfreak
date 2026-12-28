import { useState } from 'react'
import type { SpendingTransaction } from '../api/generated'
import { sortTransactions } from '../pages/spendingMetrics'
import { money } from '../utils'
import { DataTable } from './ui'

export function TransactionTable({ transactions }: { transactions: SpendingTransaction[] }) {
  const [sort, setSort] = useState({ column: 0, direction: 'descending' as 'ascending' | 'descending' })
  function change(column: number) {
    const descending = sort.column === column ? sort.direction === 'ascending' : column === 0 || column === 4
    setSort({ column, direction: descending ? 'descending' : 'ascending' })
  }

  const rows = sortTransactions(transactions, sort.column, sort.direction)
  return (
    <DataTable stickyLast headers={['Date', 'Merchant', 'Category', 'Account', 'Amount']} numeric={[4]}
      sort={{ ...sort, change }} rowKeys={rows.map(row => row.id)}
      rows={rows.map(row => [
        <span className="whitespace-nowrap">{row.date}</span>,
        <div className="min-w-24 max-w-28 wrap-anywhere sm:min-w-40 sm:max-w-sm">
          <strong className="font-medium">{row.merchant}</strong>
          {row.description !== row.merchant && <p className="mt-1 text-xs text-muted">{row.description}</p>}
        </div>,
        row.category, row.account,
        <div>
          <strong className={row.amount < 0 ? 'text-blue-700' : ''}>{money(row.amount)}</strong>
          {row.kind === 'refund' && <p className="text-xs text-blue-700">Refund</p>}
          {row.status !== 'posted' && <p className="text-xs text-amber-800 capitalize">{row.status}</p>}
        </div>,
      ])} />
  )
}
