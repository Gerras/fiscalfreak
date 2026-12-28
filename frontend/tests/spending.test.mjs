import assert from 'node:assert/strict'
import test from 'node:test'
import { breakdownAmounts, dailyAmounts, filterTransactions, largestPurchase, selectDay, sortTransactions, spendingStats } from '../src/pages/spendingMetrics.ts'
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

test('selecting a day drops only incompatible category and merchant filters', () => {
  const day = rows[0].date
  const filters = { category: 'Dining', merchant: 'Cafe', day: '', account: '', search: '' }
  const select = (data, date = day) => selectDay(data, filters, date)
  const both = { day, category: 'Dining', merchant: 'Cafe' }
  assert.deepEqual(select(rows), both)
  assert.deepEqual(select(rows, rows[2].date), { day: rows[2].date, category: '', merchant: '' })
  const sameCategory = { ...rows[0], merchant: 'Bistro' }
  const sameMerchant = { ...rows[0], category: 'Groceries' }
  assert.deepEqual(select([sameCategory]), { ...both, merchant: '' })
  assert.deepEqual(select([sameMerchant]), { ...both, category: '' })
  assert.deepEqual(select([sameCategory, sameMerchant]), { ...both, merchant: '' })
  assert.deepEqual(selectDay(rows, { ...filters, day }, ''), { ...both, day: '' })
  assert.deepEqual(selectDay([...rows, { ...sameCategory, account: 'cash' }], { ...filters, account: 'cash' }, day),
    { ...both, merchant: '' })
})

test('categories and merchants narrow one another and keep alternatives in their own list', () => {
  const purchases = [
    ...rows,
    { ...rows[0], merchant: 'Shop', amount: 300 },
    { ...rows[0], merchant: 'Shop', amount: -100 },
    { ...rows[0], merchant: 'Station', category: 'Fuel' },
  ]
  const both = { category: 'Dining', merchant: 'Shop', account: '', day: '', search: '' }
  assert.deepEqual(breakdownAmounts(purchases, both, 'merchant'), { Cafe: 850, Shop: 200 })
  assert.deepEqual(breakdownAmounts(purchases, both, 'category'), { Dining: 200, Clothing: -1150 })
  for (const field of ['category', 'merchant']) {
    const choices = breakdownAmounts(purchases, { ...both, [field]: '' }, field)
    for (const value of Object.keys(choices)) {
      assert(filterTransactions(purchases, { ...both, [field]: value }).length > 0)
    }
  }
  assert.deepEqual(breakdownAmounts(purchases, { ...both, merchant: '' }, 'category'),
    { Dining: 1050, Clothing: -1150, Fuel: 425 })
})

test('breakdowns honor the other transaction filters and retain zero-net matches', () => {
  const purchases = [...rows, { ...rows[0], amount: -850 }]
  const filters = { category: '', merchant: '', account: '', day: '', search: '' }
  for (const condition of [{ day: rows[0].date }, { account: 'card' }, { search: '#334' }]) {
    assert.deepEqual(breakdownAmounts(purchases, { ...filters, ...condition }, 'merchant'), { Cafe: 0 })
  }
  assert.deepEqual(breakdownAmounts(purchases, { ...filters, search: 'unmatched' }, 'category'), {})
})

test('sorting uses numeric signed amounts and preserves row order on ties without mutating the source', () => {
  assert.deepEqual(sortTransactions(rows, 4, 'ascending').map(row => row.id), ['c', 'a', 'b'])
  assert.deepEqual(sortTransactions(rows, 0, 'descending').map(row => row.id), ['c', 'a', 'b'])
  assert.deepEqual(sortTransactions(rows, 2, 'descending').map(row => row.id), ['a', 'b', 'c'])
  assert.deepEqual(rows.map(row => row.id), ['a', 'b', 'c'])
})

test('daily average uses elapsed calendar days and comparison starts only after local month end', () => {
  const periods = {
    '2023-12': { total: 2400, complete: false },
    '2024-01': { start: '2024-01-01', end: '2024-01-31', total: 3100, complete: true },
  }
  const days = dailyAmounts(periods['2024-01'], [
    { date: '2024-01-01', amount: 1200 },
    { date: '2024-01-04', amount: -200 },
    { date: '2024-01-31', amount: 2100 },
  ])
  const stats = (date, loaded = true) => spendingStats(periods, '2024-01', date, days, loaded)
  assert.equal(stats('2024-01-01', false).average, null)
  assert.equal(stats('2024-01-01').average, 1200)
  assert.equal(stats('2024-01-04').average, 250)
  assert.equal(stats('2024-01-05').average, 200)
  assert.equal(stats('2024-01-31').comparison, null)
  assert.deepEqual(stats('2024-02-01').comparison, {
    previous: '2023-12', cents: 700, percent: '+29.2%', partial: true,
  })
})

test('Spending compares partial months of unequal length by total and skips gaps', () => {
  const periods = {
    '2024-01': { total: 3100, complete: false },
    '2024-02': { start: '2024-02-01', end: '2024-02-29', total: 2900, complete: false },
  }
  const days = dailyAmounts(periods['2024-02'], [])
  const stats = () => spendingStats(periods, '2024-02', '2024-03-01', days, false)
  assert.equal(stats().average, 100)
  assert.deepEqual(stats().comparison, {
    previous: '2024-01', cents: -200, percent: '-6.5%', partial: true,
  })
  delete periods['2024-01']
  assert.equal(stats().comparison, null)
  assert.equal(stats().open, false)
})

test('category comparisons use the previous calendar key across years and require complete consecutive periods', () => {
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
