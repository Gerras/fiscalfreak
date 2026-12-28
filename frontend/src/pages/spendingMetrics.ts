import type { Period, SpendingTransaction } from '../api/generated'
import { amountChange, previousMonth } from '../utils.ts'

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

export function selectDay(rows: SpendingTransaction[], filters: TransactionFilter, day: string) {
  const { category, merchant } = filters
  if (!day || (!category && !merchant)) return { day, category, merchant }

  // Keep the category when both choices exist on this day but never together.
  const matches = filterTransactions(rows, { ...filters, day, category: '', merchant: '' })
  const keepCategory = category && matches.some(row => row.category === category)
  const keepMerchant = merchant && matches.some(row =>
    row.merchant === merchant && (!keepCategory || row.category === category))
  return { day, category: keepCategory ? category : '', merchant: keepMerchant ? merchant : '' }
}

export function breakdownAmounts(rows: SpendingTransaction[], filters: TransactionFilter, field: 'category' | 'merchant') {
  // Ignore this list's own selection so another matching choice can replace it.
  const totals = new Map<string, number>()
  for (const row of filterTransactions(rows, { ...filters, [field]: '' })) {
    const name = row[field]
    totals.set(name, (totals.get(name) ?? 0) + row.amount)
  }
  return Object.fromEntries(totals)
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

export function spendingStats(periods: Record<string, Period>, month: string, today: string,
  days: ReturnType<typeof dailyAmounts>, loaded: boolean) {
  const period = periods[month]
  const open = today <= period.end
  const elapsed = open ? days.filter(day => day.key <= today) : days
  // A loaded export can contain future-dated entries. Use only spending through today.
  const net = open ? elapsed.reduce((sum, day) => sum + day.total, 0) : period.total
  const average = elapsed.length && (!open || loaded) ? net / elapsed.length : null
  const previous = previousMonth(month)
  const prior = periods[previous]
  const comparison = !open && prior ? {
    ...amountChange(prior.total, period.total),
    previous,
    partial: !period.complete || !prior.complete,
  } : null
  return { average, count: elapsed.length, open, comparison }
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
