import type { Period, SpendingTransaction } from '../api/generated'

export type TransactionFilter = {
  day: string
  category: string
  merchant: string
  account: string
  search: string
}

export function filterTransactions(rows: SpendingTransaction[], filters: TransactionFilter) {
  const query = filters.search.trim().toLowerCase()
  return rows.filter(row =>
    (!filters.day || row.date === filters.day) &&
    (!filters.category || row.category === filters.category) &&
    (!filters.merchant || row.merchant === filters.merchant) &&
    (!filters.account || row.account === filters.account) &&
    (!query || row.merchant.toLowerCase().includes(query) || row.description.toLowerCase().includes(query))
  )
}

export function dailyAmounts(period: Period, rows: SpendingTransaction[]) {
  const totals = new Map<string, number>()
  for (const { date, amount } of rows) {
    totals.set(date, (totals.get(date) ?? 0) + amount)
  }
  const days = []
  const date = new Date(period.start)
  const end = new Date(period.end)
  while (date <= end) {
    const key = date.toISOString().slice(0, 10)
    days.push({ key, total: totals.get(key) ?? 0, empty: !totals.has(key) })
    date.setUTCDate(date.getUTCDate() + 1)
  }
  return days
}

export function largestPurchase(rows: SpendingTransaction[]) {
  let largest: SpendingTransaction | undefined
  for (const row of rows) {
    if (row.kind === 'expense' && row.amount > (largest?.amount ?? 0)) largest = row
  }
  return largest
}

const transactionColumns = ['date', 'merchant', 'category', 'account', 'amount'] as const

export function sortTransactions(rows: SpendingTransaction[], column: number, direction: 'ascending' | 'descending') {
  const field = transactionColumns[column]
  return rows.slice().sort((a, b) => {
    const comparison = field === 'amount' ? a.amount - b.amount : a[field].localeCompare(b[field])
    return direction === 'ascending' ? comparison : -comparison
  })
}
