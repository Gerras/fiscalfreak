import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import type { Dashboard, Forecast, RecurringItem } from '../api/generated'
import { Card, DataTable, Details, StatusBadge, inputClass } from '../components/ui'
import { money } from '../utils'
import { restoreBudgetStatus, saveBudgetStatus } from './budgetStatus'

type ReportProps = { data: Dashboard }
const SpendingChart = lazy(() => import('../components/SpendingChart'))

export function Overview({ data, active }: ReportProps & { active: boolean }) {
  const periods = Object.entries(data.periods)
  return (
    <Card title="Monthly spending" actions={<span className="text-sm text-muted">Total for all periods <strong className="ml-1 text-ink">{money(data.net)}</strong></span>}>
      {active && (
        <Suspense fallback={<div className="h-56" />}>
          <SpendingChart periods={data.periods} />
        </Suspense>
      )}
      <DataTable sticky headers={['Period', 'Dates', 'Coverage', 'Purchases', 'Refunds', 'Net spending', 'Pending excluded']}
        numeric={[3, 4, 5, 6]} rows={periods.map(([month, p]) => [
          <span className="whitespace-nowrap">{month}</span>,
          <span className="whitespace-nowrap">{p.start} – {p.end}</span>,
          <span className="whitespace-nowrap"><StatusBadge status={p.complete ? 'Complete' : 'Partial / unverified'} /></span>,
          money(p.charges), money(p.refunds), <strong>{money(p.total)}</strong>, money(p.pending),
        ])} />
      <p className="mt-4 text-sm text-muted">Coverage is inferred from export filters or observed dates. Only consecutive complete periods are compared.</p>
    </Card>
  )
}

function categoryChange(data: Dashboard, category: string) {
  const [current, previous] = Object.keys(data.periods).sort().reverse()
  if (!current || !previous || !data.periods[current].complete || !data.periods[previous].complete) return '—'
  const monthIndex = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5))
  if (monthIndex(current) !== monthIndex(previous) + 1) return '—'
  const before = data.periods[previous].categories[category] ?? 0
  const change = (data.periods[current].categories[category] ?? 0) - before
  if (before <= 0) return money(change)
  const percent = (change / before * 100).toFixed(1)
  return money(change) + ' (' + (change >= 0 ? '+' : '') + percent + '%)'
}

function Breakdown({ data, group }: ReportProps & { group: 'categories' | 'groceries' }) {
  const months = Object.keys(data.periods).sort()
  const names = new Set(months.flatMap(key => Object.keys(data.periods[key][group])))
  const categories = group === 'categories'
  const headers = [categories ? 'Category' : 'Store', ...months]
  if (categories) headers.push('Latest MoM change')
  return (
    <DataTable sticky headers={headers} numeric={headers.map((_, i) => i).slice(1)}
      rows={Array.from(names).sort().map(name => [
        name, ...months.map(key => money(data.periods[key][group][name] ?? 0)),
        ...(categories ? [categoryChange(data, name)] : []),
      ])} />
  )
}

export function Categories({ data }: ReportProps) {
  const latest = Object.keys(data.periods).sort().at(-1)
  const amounts = Object.entries(latest ? data.periods[latest].categories : {}).sort((a, b) => b[1] - a[1])
  const maximum = Math.max(1, ...amounts.map(([, value]) => value))
  return (
    <>
      <Card title="Category trends"><Breakdown data={data} group="categories" /></Card>
      <Details title="Spending by category · latest period">
        <div className="space-y-3">
          {amounts.map(([name, amount]) => (
            <div key={name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-sm sm:grid-cols-[1fr_2fr_110px]">
              <span>{name}</span>
              <div className="col-span-2 row-start-2 h-2 rounded-full bg-paper sm:col-span-1 sm:row-start-1 sm:col-start-2">
                <div className="h-full rounded-full bg-brand" style={{ width: Math.max(0, amount / maximum * 100) + '%' }} />
              </div>
              <strong className="text-right">{money(amount)}</strong>
            </div>
          ))}
        </div>
      </Details>
    </>
  )
}

export function Groceries({ data }: ReportProps) {
  return <Card title="Groceries by merchant"><Breakdown data={data} group="groceries" /></Card>
}

export function Recurring({ forecast, active }: { forecast: Forecast; active: boolean }) {
  const [filter, setFilter] = useState('')
  const statuses = useMemo(() => [...new Set(forecast.items.map(item => item.status))].sort(), [forecast.items])
  useEffect(() => {
    if (!active) return
    const restore = () => {
      if (window.location.hash === '#budget') setFilter(restoreBudgetStatus(statuses))
    }
    restore()
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [active, statuses])

  function changeFilter(status: string) {
    setFilter(status)
    saveBudgetStatus(status)
  }

  const subscriptions = forecast.items.filter(item =>
    item.forecast_active && item.frequency === 'monthly' && item.category === 'Subscriptions'
  ).reduce((sum, item) => sum + item.amount, 0)
  const costs = [
    ['Monthly subscriptions', subscriptions],
    ['Other monthly services', forecast.monthly - subscriptions],
    ['Monthly bills', forecast.monthly],
    ['Quarterly costs', forecast.quarterly],
    ['Annual costs', forecast.annual],
    ['Monthly equivalent', forecast.monthly_equivalent],
  ] as const
  return (
    <>
      <Card title="Recurring forecast" actions={<span className="text-sm text-muted">As of {forecast.as_of}</span>}>
        <dl className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
          {costs.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="mt-1 text-xl font-semibold tracking-tight">{money(value)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 text-sm text-muted">
          Monthly equivalent includes {money(forecast.quarterly_monthly_equivalent)} for quarterly purchases
          and {money(forecast.annual_monthly_equivalent)} for annual renewals.
        </p>
        {forecast.ending_monthly > 0 && <p className="mt-2 text-sm">Monthly after planned endings <b>{money(forecast.monthly_equivalent - forecast.ending_monthly)}</b></p>}
      </Card>
      <Card title="Recurring services" actions={
        <label className="flex items-center gap-2 text-sm font-medium">
          Status
          <select className={inputClass} id="budget-status" value={filter} onChange={event => changeFilter(event.target.value)}>
            <option value="">All statuses</option>
            {statuses.map(status => <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>)}
          </select>
        </label>
      }>
        <DataTable headers={['Service', 'Category', 'Frequency', 'Amount', 'Status', 'Billing / renewal', 'Notes']}
          numeric={[3]} rows={forecast.items.filter(item => !filter || item.status === filter).map(item => [
            <span className="font-medium">{item.name}</span>, item.category, item.frequency, money(item.amount),
            <StatusBadge status={item.status} />,
            item.renewal_month || item.final_payment || item.billing_day || 'Unknown',
            <span className="block min-w-48 max-w-md text-muted">{item.note}</span>,
          ])} />
      </Card>
    </>
  )
}

function observation(item: RecurringItem, data: Dashboard, latest?: string) {
  if (!item.forecast_active) return 'Excluded from forecast'
  if (item.frequency !== 'monthly') return 'Budgeted ' + item.frequency
  if (latest && Object.hasOwn(item.actual_by_period, latest)) {
    const difference = item.actual_by_period[latest] - item.amount
    return difference ? 'Different from budget: ' + money(difference) : 'Matches budget'
  }
  return latest && data.periods[latest].complete
    ? 'No matched charge in latest complete period. Verify.'
    : 'No matched charge in latest period / incomplete coverage'
}

export function Actuals({ data }: ReportProps) {
  const months = Object.keys(data.periods).sort()
  return (
    <Card title="Recurring actuals vs budget">
      <DataTable sticky headers={['Service', 'Budget amount', 'Frequency', ...months, 'Latest observation']}
        numeric={[1, ...months.map((_, i) => i + 3)]} rows={data.forecast.items.map(item => [
          item.name, money(item.amount), item.frequency,
          ...months.map(key => money(item.actual_by_period[key])),
          <span className="block min-w-48">{observation(item, data, months.at(-1))}</span>,
        ])} />
      <p className="mt-4 text-sm text-muted">Only matched merchant charges are shown. A dash indicates no match. Historical amounts are preserved.</p>
    </Card>
  )
}

export function Review({ data }: ReportProps) {
  return (
    <>
      <Card title="Needs review" actions={
        <div className="flex flex-wrap gap-4 text-sm">
          <a href="/review.csv" download className="flex items-center gap-2"><Download size={16} aria-hidden />Review CSV</a>
          <a href="/ledger.csv" download className="flex items-center gap-2"><Download size={16} aria-hidden />Full ledger CSV</a>
        </div>
      }>
        <p className="mb-3 text-sm leading-relaxed text-muted">These transactions need a second look. Check the Reason column for possible duplicates, unclear categories or charges from cancelled subscriptions.</p>
        <DataTable headers={['Date', 'Merchant', 'Amount', 'Reason']} numeric={[2]}
          rows={data.review.slice().reverse().map(item => [
            <span className="whitespace-nowrap">{item.date}</span>, item.description, money(item.amount), item.review_reason,
          ])} />
      </Card>
      <h2 className="pt-2 text-lg font-semibold tracking-tight">Data Quality &amp; Reconciliation</h2>
      <Details
        title="Coverage by account"
        description="See which dates your imports cover for each account. If a file has no date range, we use its first and last transactions, so a gap may simply mean there was no activity."
      >
        <DataTable headers={['Account', 'Export ranges or observed dates']} rows={Object.entries(data.coverage).sort().map(([account, dates]) => [
          account, dates.slice().sort().map(range => range.join(' – ')).join(', '),
        ])} />
      </Details>
      <Details
        title="Excluded movements"
        description="These totals show what we left out of net spending each period, including income, rewards and transfers. We exclude credit card payments so each purchase counts only once."
      >
        <DataTable headers={['Period', 'Excluded movement', 'Signed amount']} numeric={[2]}
          rows={Object.entries(data.periods).flatMap(([month, p]) => Object.entries(p.excluded).map(([kind, amount]) => [month, kind, money(amount)]))} />
      </Details>
    </>
  )
}
