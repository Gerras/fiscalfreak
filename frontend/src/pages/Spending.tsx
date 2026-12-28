import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, CalendarDays, CircleDollarSign, ShoppingBag } from 'lucide-react'
import type { Dashboard, SpendingSummary as Summary } from '../api/generated'
import { getSpendingSummaryOptions, getTransactionsOptions } from '../api/generated/@tanstack/react-query.gen'
import { MonthPicker } from '../components/MonthPicker'
import { RankedBarList } from '../components/RankedBarList'
import { ActiveFilters, TransactionFilters } from '../components/TransactionFilters'
import { useReturnedPage, useServerTable } from '../components/table/useServerTable'
import { TransactionTable, transactionColumns } from '../components/TransactionTable'
import { Alert, Card, StatCard, StatGrid, StatusBadge } from '../components/ui'
import { localMonth, money, monthLabel } from '../utils'
import { dailyAmounts, selectDay, spendingStats, type TransactionFilter } from './spendingMetrics'
import { useUrlFilters } from './useUrlFilters'

const AmountBarChart = lazy(() => import('../components/AmountBarChart'))

export function useSpending(data: Dashboard, active: boolean) {
  const months = useMemo(() => Object.keys(data.periods).sort(), [data.periods])
  const { params, change } = useUrlFilters(active, 'month', months, months.at(-1))
  const month = params?.get('month') ?? ''
  const period = data.periods[month]
  const report = useQuery({
    ...getSpendingSummaryOptions({ query: { period: month } }),
    enabled: active && !!period,
  })
  const summary = report.data
  const days = useMemo(() => period ? dailyAmounts(period, summary?.daily ?? {}) : [], [period, summary])
  return { months, month, period, summary, days, params, change, cycle: !!data.cycle_day, isPending: report.isPending }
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
  const { month, period, summary, days, cycle } = state
  const today = useToday()
  if (!period) return null
  const largest = summary?.largest
  const { average, count, open, comparison } = spendingStats(periods, month, today, days, !!summary)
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
        value={money(largest?.amount)} detail={largest ? largest.merchant : summary ? 'No purchases' : '—'} />
      <StatCard title="Change vs previous" icon={ArrowLeftRight}
        value={money(comparison?.cents)} detail={comparisonDetail} />
    </StatGrid>
  )
}

export function Spending({ state }: { state: SpendingState }) {
  const { months, month, period, summary, params, change, isPending } = state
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
      {isPending ? <p role="status">Loading spending…</p> : summary ? (
        <SpendingReport key={month} period={period} summary={summary}
          days={state.days} params={params} change={change} />
      ) : <Alert>Spending could not be loaded. Choose another month or refresh to try again.</Alert>}
    </>
  )
}

function SpendingReport({ period, summary, params, change, days }: {
  period: Dashboard['periods'][string]
  summary: Summary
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
  const [search, setSearch] = useState('')
  useEffect(() => {
    if (!filters.search) return setSearch('')
    const timeout = window.setTimeout(() => setSearch(filters.search), 180)
    return () => window.clearTimeout(timeout)
  }, [filters.search])
  const searching = filters.search !== search
  const selection = { period: summary.period, ...filters, search }
  const narrowed = Object.values(filters).some(Boolean)
  const breakdown = useQuery({
    ...getSpendingSummaryOptions({ query: selection }),
    enabled: narrowed && !searching,
    placeholderData: keepPreviousData,
  })
  const updatingChoices = narrowed && (searching || breakdown.isPlaceholderData || breakdown.isPending)
  const choices = narrowed ? breakdown.data ?? summary : summary
  const { categories, merchants } = choices
  const { state, query } = useServerTable('transactions', transactionColumns)
  const transactionQuery = { ...selection, ...query }
  const result = useQuery({
    ...getTransactionsOptions({ query: transactionQuery }),
    enabled: !searching,
    placeholderData: keepPreviousData,
  })
  const page = result.data
  const pending = searching || result.isPlaceholderData || result.isPending
  useReturnedPage(state, pending ? undefined : page?.page)

  // Wait for the current selection's day matches if the user clicked during a request.
  const [queuedDay, setQueuedDay] = useState('')
  useEffect(() => {
    if (queuedDay && !updatingChoices) {
      const { day, category, merchant } = selectDay(choices.day_matches[queuedDay], filters, queuedDay)
      change({ day, category })
      setPrivateFilters(current => ({ ...current, merchant }))
      setQueuedDay('')
    }
  }, [queuedDay, updatingChoices, choices, filters, change])

  function filter(key: keyof TransactionFilter, value: string) {
    state.setPage(1)
    if (key === 'day' && value) return setQueuedDay(value)
    setQueuedDay('')
    if (key === 'day' || key === 'category') change({ [key]: value })
    else setPrivateFilters(current => ({ ...current, [key]: value }))
  }

  function clear() {
    state.setPage(1)
    setQueuedDay('')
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
      {narrowed && breakdown.isError && <Alert>Unable to update filter choices. <button className="underline" onClick={() => breakdown.refetch()}>Retry</button></Alert>}
      <div className="grid gap-4 lg:grid-cols-2" aria-busy={updatingChoices} inert={updatingChoices}>
        <Card title="Spending by category">
          <RankedBarList amounts={categories} selected={filters.category} select={name => filter('category', name)} />
        </Card>
        <Card title="Top merchants">
          <RankedBarList amounts={merchants} limit={10} selected={filters.merchant} select={name => filter('merchant', name)} />
        </Card>
      </div>
      <Card title="Transactions" actions={
        <span role="status" className="text-sm text-muted">
          {pending ? 'Updating…' : page && <>{page.total_count} of {summary.transaction_count} transactions · Net <strong className="text-ink">{money(page.filtered_net_cents)}</strong></>}
        </span>
      }>
        <TransactionFilters accounts={summary.accounts} days={Object.keys(summary.daily)}
          categories={Object.keys(categories)} merchants={Object.keys(merchants)}
          filters={filters} change={filter} clear={clear} />
        <ActiveFilters filters={filters} change={filter} />
        {result.isError ? (
          <Alert>Unable to load transactions. <button className="underline" onClick={() => result.refetch()}>Retry</button></Alert>
        ) : (
          <TransactionTable page={page} state={state} pending={pending} query={transactionQuery}
            empty={summary.transaction_count ? 'No matching transactions. Clear filters to see all transactions.' : 'No spending this period.'} />
        )}
      </Card>
    </>
  )
}
