import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyAmounts, filterTransactions, largestPurchase, sortTransactions } from '../src/pages/spendingMetrics.ts'
import { periodChange } from '../src/utils.ts'

const rows = [
  { id: 'a', date: '2025-12-18', merchant: 'Cafe', description: 'CAFE #334', category: 'Dining', account: 'card', amount: 425, kind: 'expense' },
  { id: 'b', date: '2025-12-18', merchant: 'Cafe', description: 'CAFE #334', category: 'Dining', account: 'card', amount: 425, kind: 'expense' },
  { id: 'c', date: '2026-01-17', merchant: 'Shop', description: 'Return', category: 'Clothing', account: 'cash', amount: -1150, kind: 'refund' },
]

test('daily net amounts include both ends of the reporting cycle, refunds and empty days', () => {
  const days = dailyAmounts({ start: '2025-12-18', end: '2026-01-17' }, rows)
  assert.equal(days.length, 31)
  assert.deepEqual(days[0], { key: '2025-12-18', total: 850, empty: false })
  assert.deepEqual(days[1], { key: '2025-12-19', total: 0, empty: true })
  assert.deepEqual(days.at(-1), { key: '2026-01-17', total: -1150, empty: false })
  assert.equal(days.reduce((sum, day) => sum + day.total, 0), -300)
})

test('leap day and offsetting transactions remain visible when net spending is zero', () => {
  const cycle = { start: '2024-02-01', end: '2024-02-29' }
  const days = dailyAmounts(cycle, [
    { date: cycle.end, amount: 100 }, { date: cycle.end, amount: -100 },
  ])
  assert.equal(days.length, 29)
  assert.deepEqual(days.at(-1), { key: cycle.end, total: 0, empty: false })
})

test('largest purchase excludes refunds and stays empty for refund-only periods', () => {
  assert.equal(largestPurchase(rows).id, 'a')
  assert.equal(largestPurchase([rows[2]]), undefined)
  assert.equal(largestPurchase([]), undefined)
})

test('all filters combine, search covers the statement description and merchant, and duplicates remain distinct', () => {
  const filters = { day: '2025-12-18', category: 'Dining', merchant: 'Cafe', account: 'card', search: ' #334 ' }
  assert.deepEqual(filterTransactions(rows, filters).map(row => row.id), ['a', 'b'])
  assert.deepEqual(filterTransactions(rows, { ...filters, account: 'cash' }), [])
  assert.deepEqual(filterTransactions(rows, { ...filters, category: 'Clothing' }), [])
  assert.deepEqual(filterTransactions(rows, { ...filters, day: '2026-01-17' }), [])
  assert.deepEqual(filterTransactions(rows, { ...filters, merchant: 'Shop' }), [])
  assert.deepEqual(filterTransactions(rows, { search: 'sHoP' }), [rows[2]])
})

test('sorting uses numeric signed amounts and preserves row order on ties without mutating the source', () => {
  assert.deepEqual(sortTransactions(rows, 4, 'ascending').map(row => row.id), ['c', 'a', 'b'])
  assert.deepEqual(sortTransactions(rows, 0, 'descending').map(row => row.id), ['c', 'a', 'b'])
  assert.deepEqual(sortTransactions(rows, 2, 'descending').map(row => row.id), ['a', 'b', 'c'])
  assert.deepEqual(rows.map(row => row.id), ['a', 'b', 'c'])
})

test('comparisons use the previous calendar key across years and require complete consecutive periods', () => {
  const periods = {
    '2025-12': { complete: true, total: 1000 },
    '2026-01': { complete: true, total: 750 },
    '2026-03': { complete: true, total: 900 },
    '2026-04': { complete: false, total: 800 },
    '2026-05': { complete: true, total: 1000 },
  }
  const change = month => periodChange(periods, month, p => p.total)
  assert.deepEqual(change('2026-01'), { cents: -250, percent: '-25.0%' })
  assert.equal(change('2026-03'), null)
  assert.equal(change('2026-04'), null)
  assert.equal(change('2026-05'), null)
  periods['2025-12'].total = 0
  assert.deepEqual(change('2026-01'), { cents: 750, percent: '' })
  periods['2025-12'].total = -250
  assert.deepEqual(change('2026-01'), { cents: 1000, percent: '' })
})
