import { lazy, Suspense, useMemo } from 'react'
import { Download } from 'lucide-react'
import type { Dashboard, Forecast, Period, RecurringItem } from '../api/generated'
import { Card, Details, Select, StatusBadge } from '../components/ui'
import { DataTable, type TableColumn } from '../components/table/DataTable'
import { amountColumn } from '../components/table/amountColumn'
import { useTableState } from '../components/table/useTableState'
import { RankedBarList } from '../components/RankedBarList'
import { money, monthLabel, periodChange } from '../utils'
import { ReviewQueue } from './ReviewQueue'
import { spendingLink } from './urlFilters'
import { useUrlFilters } from './useUrlFilters'

type ReportProps = { data: Dashboard }
const AmountBarChart = lazy(() => import('../components/AmountBarChart'))

export function Overview({ data, active, openSpending }: ReportProps & { active: boolean; openSpending: (month: string) => void }) {
  const periods = Object.entries(data.periods).sort(([a], [b]) => a.localeCompare(b))
  return (
    <Card title="Monthly spending" actions={<span className="text-sm text-muted">Total for all periods <strong className="ml-1 text-ink">{money(data.net)}</strong></span>}>
      {active && periods.length > 0 && (
        <div className="mb-5">
          <div className="mb-2 flex flex-wrap gap-4 text-xs text-muted">
            {periods.some(([, period]) => period.complete) && (
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand" />Complete</span>
            )}
            {periods.some(([, period]) => !period.complete) && (
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[#73ab9c]" />Partial or unverified coverage</span>
            )}
          </div>
          <Suspense fallback={<div className="h-56" />}>
            <AmountBarChart points={periods.map(([key, { total, complete }]) => ({ key, total, complete }))}
              label={monthLabel} select={openSpending} />
          </Suspense>
        </div>
      )}
      <DataTable<[string, Period]> id="overview" label="Monthly spending" rows={periods} rowId={([month]) => month}
        columns={[
          {
            id: 'period', header: 'Period', pin: 'left', value: ([month]) => month,
            cell: ([month]) => (
              <a className="whitespace-nowrap" href={spendingLink(month)} aria-label={`View spending for ${monthLabel(month)}`}
                onClick={event => {
                  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return
                  event.preventDefault()
                  openSpending(month)
                }}>{month}</a>
            ),
          },
          { id: 'dates', header: 'Dates', className: 'whitespace-nowrap', value: ([, p]) => p.start + ' – ' + p.end },
          {
            id: 'coverage', header: 'Coverage', className: 'whitespace-nowrap',
            value: ([, p]) => p.complete ? 'Complete' : 'Partial / unverified',
            cell: ([, p]) => <StatusBadge status={p.complete ? 'Complete' : 'Partial / unverified'} />,
          },
          amountColumn('purchases', 'Purchases', ([, p]) => p.charges),
          amountColumn('refunds', 'Refunds', ([, p]) => p.refunds),
          { ...amountColumn<[string, Period]>('net', 'Net spending', ([, p]) => p.total), cellClassName: 'font-bold' },
          amountColumn('pending', 'Pending excluded', ([, p]) => p.pending),
        ]} />
      <p className="mt-4 text-sm text-muted">Coverage is inferred from export filters or observed dates. Spending comparisons can include partial periods.</p>
    </Card>
  )
}

function Breakdown({ data, group }: ReportProps & { group: 'categories' | 'groceries' }) {
  const months = Object.keys(data.periods).sort()
  const names = new Set(months.flatMap(key => Object.keys(data.periods[key][group])))
  const categories = group === 'categories'
  const rows = Array.from(names).sort().map(name => ({
    name,
    change: categories ? periodChange(data.periods, months.at(-1)!, period => period.categories[name] ?? 0) : null,
  }))
  const columns: TableColumn<typeof rows[number]>[] = [
    { id: 'name', header: categories ? 'Category' : 'Store', pin: 'left', value: row => row.name },
    ...months.map(month => amountColumn<typeof rows[number]>(month, month, row => data.periods[month][group][row.name] ?? 0)),
  ]
  if (categories) columns.push({
    id: 'change', header: 'Latest MoM change', numeric: true, value: row => row.change?.cents,
    cell: ({ change }) => change ? money(change.cents) + (change.percent ? ' (' + change.percent + ')' : '') : '—',
  })
  return (
    <DataTable id={group} label={categories ? 'Category trends' : 'Groceries by merchant'}
      columns={columns} rows={rows} rowId={row => row.name} />
  )
}

export function Categories({ data }: ReportProps) {
  const latest = Object.keys(data.periods).sort().at(-1)
  return (
    <>
      <Card title="Category trends"><Breakdown data={data} group="categories" /></Card>
      <Details title="Spending by category · latest period">
        <RankedBarList amounts={latest ? data.periods[latest].categories : {}} />
      </Details>
    </>
  )
}

export function Groceries({ data }: ReportProps) {
  return <Card title="Groceries by merchant"><Breakdown data={data} group="groceries" /></Card>
}

const recurringColumns: TableColumn<RecurringItem>[] = [
  { id: 'service', header: 'Service', value: item => item.name, hideable: false, cellClassName: 'font-medium' },
  { id: 'category', header: 'Category', value: item => item.category },
  { id: 'frequency', header: 'Frequency', value: item => item.frequency },
  amountColumn('amount', 'Amount', item => item.amount),
  { id: 'status', header: 'Status', value: item => item.status, cell: item => <StatusBadge status={item.status} /> },
  {
    id: 'billing', header: 'Billing / renewal',
    value: item => item.renewal_month || item.final_payment || item.billing_day || 'Unknown',
  },
  {
    id: 'notes', header: 'Notes', value: item => item.note,
    cell: item => <span className="block min-w-48 max-w-md text-muted">{item.note}</span>,
  },
]

export function Recurring({ forecast, active }: { forecast: Forecast; active: boolean }) {
  const statuses = useMemo(() => [...new Set(forecast.items.map(item => item.status))].sort(), [forecast.items])
  const { params, change } = useUrlFilters(active, 'status', statuses)
  const state = useTableState('recurring', recurringColumns.map(column => column.id))
  const filter = params?.get('status') ?? ''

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
          <Select id="budget-status" value={filter} onChange={event => {
            change({ status: event.target.value })
            state.setPage(1)
          }}>
            <option value="">All statuses</option>
            {statuses.map(status => <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>)}
          </Select>
        </label>
      }>
        <DataTable id="recurring" label="Recurring services" state={state} columns={recurringColumns}
          rows={forecast.items.filter(item => !filter || item.status === filter)} />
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
      <DataTable<RecurringItem> id="actuals" label="Recurring actuals vs budget" rows={data.forecast.items}
        columns={[
          { id: 'service', header: 'Service', pin: 'left', value: item => item.name },
          amountColumn('budget', 'Budget amount', item => item.amount),
          { id: 'frequency', header: 'Frequency', value: item => item.frequency },
          ...months.map(month => amountColumn<RecurringItem>(month, month, item => item.actual_by_period[month])),
          {
            id: 'observation', header: 'Latest observation', value: item => observation(item, data, months.at(-1)),
            cellClassName: 'min-w-48',
          },
        ]} />
      <p className="mt-4 text-sm text-muted">Only matched merchant charges are shown. A dash indicates no match. Historical amounts are preserved.</p>
    </Card>
  )
}

export function Review({ data, active }: ReportProps & { active: boolean }) {
  const coverage = Object.entries(data.coverage).sort().map(([account, dates]) => ({
    account, ranges: dates.slice().sort().map(range => range.join(' – ')).join(', '),
  }))
  const excluded = Object.entries(data.periods).flatMap(([month, period]) =>
    Object.entries(period.excluded).map(([kind, amount]) => ({ month, kind, amount })))
  return (
    <>
      <Card title="Needs review" actions={
        <div className="flex flex-wrap gap-4 text-sm">
          <a href="/review.csv" download className="flex items-center gap-2"><Download size={16} aria-hidden />Review CSV</a>
          <a href="/ledger.csv" download className="flex items-center gap-2"><Download size={16} aria-hidden />Full ledger CSV</a>
        </div>
      }>
        <p className="mb-3 text-sm leading-relaxed text-muted">These transactions need a second look. Check the Reason column for possible duplicates, unclear categories or charges from cancelled subscriptions.</p>
        <ReviewQueue active={active} />
      </Card>
      <h2 className="pt-2 text-lg font-semibold tracking-tight">Data Quality &amp; Reconciliation</h2>
      <Details
        title="Coverage by account"
        description="See which dates your imports cover for each account. If a file has no date range, we use its first and last transactions, so a gap may simply mean there was no activity."
      >
        <DataTable id="coverage" label="Coverage by account" rows={coverage} rowId={row => row.account}
          columns={[
            { id: 'account', header: 'Account', hideable: false, value: row => row.account },
            { id: 'ranges', header: 'Export ranges or observed dates', value: row => row.ranges },
          ]} />
      </Details>
      <Details
        title="Excluded movements"
        description="These totals show what we left out of net spending each period, including income, rewards and transfers. We exclude credit card payments so each purchase counts only once."
      >
        <DataTable<typeof excluded[number]> id="excluded" label="Excluded movements" rows={excluded}
          columns={[
            { id: 'period', header: 'Period', hideable: false, value: row => row.month },
            { id: 'kind', header: 'Excluded movement', hideable: false, value: row => row.kind },
            amountColumn('amount', 'Signed amount', row => row.amount),
          ]} />
      </Details>
    </>
  )
}
