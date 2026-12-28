import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, CalendarDays, CircleDollarSign, ShoppingBag } from 'lucide-react'
import type { Dashboard, SpendingTransaction } from '../api/generated'
import { getSpendingOptions } from '../api/generated/@tanstack/react-query.gen'
import { MonthPicker } from '../components/MonthPicker'
import { RankedBarList } from '../components/RankedBarList'
import { ActiveFilters, TransactionFilters } from '../components/TransactionFilters'
import { TransactionTable } from '../components/TransactionTable'
import { Alert, Card, StatCard, StatGrid, StatusBadge } from '../components/ui'
import { localMonth, money, monthLabel } from '../utils'
import { breakdownAmounts, dailyAmounts, filterTransactions, largestPurchase, selectDay, spendingStats, type TransactionFilter } from './spendingMetrics'
import { useUrlFilters } from './useUrlFilters'

const AmountBarChart = lazy(() => import('../components/AmountBarChart'))

export function useSpending(data: Dashboard, active: boolean) {
  const months = useMemo(() => Object.keys(data.periods).sort(), [data.periods])
  const { params, change } = useUrlFilters(active, 'month', months, months.at(-1))
  const month = params?.get('month') ?? ''
  const period = data.periods[month]
  const report = useQuery({
    ...getSpendingOptions({ query: { period: month } }),
    enabled: active && !!period,
  })
  const transactions = report.data?.transactions
  const days = useMemo(() => period ? dailyAmounts(period, transactions ?? []) : [], [period, transactions])
  return { months, month, period, transactions, days, params, change, cycle: !!data.cycle_day, isPending: report.isPending }
}

type SpendingState = ReturnType<typeof useSpending>

function localDay() {
  const now = new Date()
  return localMonth(now) + '-' + String(now.getDate()).padStart(2, '0')
}

function useToday() {
  const [today, setToday] = useState(localDay)
  useEffect(() => {
    const midnight = new Date()
    midnight.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(() => setToday(localDay()), midnight.getTime() - Date.now())
    return () => window.clearTimeout(timer)
  }, [today])
  return today
}

export function SpendingSummary({ periods, state }: { periods: Dashboard['periods']; state: SpendingState }) {
  const { month, period, transactions, days, cycle } = state
  const today = useToday()
  if (!period) return null
  const largest = largestPurchase(transactions ?? [])
  const { average, count, open, comparison } = spendingStats(periods, month, today, days, !!transactions)
  const unit = cycle ? 'cycle' : 'month'
  const averageDetail = `${count} ${count === 1 ? 'day' : 'days'}${open ? ' through today' : ''}`
  const comparisonDetail = comparison
    ? [comparison.percent, 'vs ' + monthLabel(comparison.previous), comparison.partial && 'Partial coverage'].filter(Boolean).join(' · ')
    : open ? `Available after this ${unit} ends` : `No data for the previous ${unit}`
  return (
    <StatGrid>
      <StatCard title="Net spending" tone="featured" icon={CircleDollarSign}
        value={money(period.total)} detail={monthLabel(month)} />
      <StatCard title="Daily average" icon={CalendarDays}
        value={money(average)}
        detail={average == null ? 'Awaiting spending data' : averageDetail + (period.complete ? '' : ' · Partial coverage')} />
      <StatCard title="Largest purchase" icon={ShoppingBag}
        value={money(largest?.amount)} detail={largest ? largest.merchant : transactions ? 'No purchases' : '—'} />
      <StatCard title="Change vs previous" icon={ArrowLeftRight}
        value={money(comparison?.cents)} detail={comparisonDetail} />
    </StatGrid>
  )
}

export function Spending({ state }: { state: SpendingState }) {
  const { months, month, period, transactions, params, change, isPending } = state
  if (!months.length) return <Card title="Spending">No reporting periods available.</Card>
  if (!period || !params) return <p role="status">Loading spending…</p>
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker month={month} months={months}
          chooseMonth={month => change({ month, category: '', day: '' }, true)} />
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {period.start} – {period.end}
          <StatusBadge status={period.complete ? 'Complete' : 'Partial / unverified'} />
        </div>
      </div>
      {!period.complete && <Alert>Coverage is partial or unverified. Totals, daily averages and comparisons use recorded transactions only.</Alert>}
      {isPending ? <p role="status">Loading spending…</p> : transactions ? (
        <SpendingReport key={month} period={period} transactions={transactions}
          days={state.days} params={params} change={change} />
      ) : <Alert>Spending could not be loaded. Choose another month or refresh to try again.</Alert>}
    </>
  )
}

function SpendingReport({ period, transactions, params, change, days }: {
  period: Dashboard['periods'][string]
  transactions: SpendingTransaction[]
  days: SpendingState['days']
} & ReturnType<typeof useUrlFilters>) {
  const [privateFilters, setPrivateFilters] = useState({ merchant: '', account: '', search: '' })
  const day = params?.get('day') ?? ''
  const category = params?.get('category') ?? ''
  const validDay = days.some(point => point.key === day && !point.empty)
  const validCategory = Object.hasOwn(period.categories, category)
  useEffect(() => {
    if ((day && !validDay) || (category && !validCategory)) {
      change({ day: validDay ? day : '', category: validCategory ? category : '' })
    }
  }, [day, category, validDay, validCategory, change])

  const filters = { ...privateFilters, day: validDay ? day : '', category: validCategory ? category : '' }
  const filtered = filterTransactions(transactions, filters)
  const categories = breakdownAmounts(transactions, filters, 'category')
  const merchants = breakdownAmounts(transactions, filters, 'merchant')
  const total = filtered.reduce((sum, row) => sum + row.amount, 0)

  function filter(key: keyof TransactionFilter, value: string) {
    if (key === 'day') {
      const { day, category, merchant } = selectDay(transactions, filters, value)
      change({ day, category })
      setPrivateFilters(current => ({ ...current, merchant }))
    } else if (key === 'category') change({ category: value })
    else setPrivateFilters(current => ({ ...current, [key]: value }))
  }

  function clear() {
    setPrivateFilters({ merchant: '', account: '', search: '' })
    change({ day: '', category: '' })
  }

  return (
    <>
      <Card title="Daily net spending" actions={<span className="text-sm text-muted">Select a day to filter transactions</span>}>
        <Suspense fallback={<div className="h-56" />}>
          <AmountBarChart points={days} label={key => key} tick={key => String(Number(key.slice(-2)))}
            selected={filters.day} select={key => filter('day', key === filters.day ? '' : key)} />
        </Suspense>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Spending by category">
          <RankedBarList amounts={categories} selected={filters.category} select={name => filter('category', name)} />
        </Card>
        <Card title="Top merchants">
          <RankedBarList amounts={merchants} limit={10} selected={filters.merchant} select={name => filter('merchant', name)} />
        </Card>
      </div>
      <Card title="Transactions" actions={
        <span role="status" className="text-sm text-muted">
          {filtered.length} of {transactions.length} transactions · Net <strong className="text-ink">{money(total)}</strong>
        </span>
      }>
        <TransactionFilters rows={transactions} categories={Object.keys(categories)} merchants={Object.keys(merchants)}
          filters={filters} change={filter} clear={clear} />
        <ActiveFilters filters={filters} change={filter} />
        {filtered.length ? <TransactionTable transactions={filtered} /> : (
          <p className="py-4 text-sm text-muted">{transactions.length ? 'No matching transactions. Clear filters to see all transactions.' : 'No spending this period.'}</p>
        )}
      </Card>
    </>
  )
}
