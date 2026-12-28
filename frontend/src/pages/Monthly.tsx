import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import type { MonthlyData, MonthlySnapshot } from '../api/generated'
import { getMonthlyOptions, getMonthlyQueryKey, saveMonthlyMutation } from '../api/generated/@tanstack/react-query.gen'
import { MonthPicker } from '../components/MonthPicker'
import { DataTable, type TableColumn } from '../components/table/DataTable'
import { amountColumn } from '../components/table/amountColumn'
import { Alert, Button, Card, CurrencyInput, SaveBar, StatusBadge, inputClass } from '../components/ui'
import { localMonth, money, monthLabel, saveError } from '../utils'
import {
  defaultPlan, editField, isConfirmed, labels, settings, totals,
  type Overrides, type Plans,
} from './monthlyPlan'

export function Monthly() {
  const { data, isPending } = useQuery(getMonthlyOptions())
  if (isPending) return <p role="status">Loading monthly plans…</p>
  if (!data) return <Alert>Local overrides could not be loaded. Refresh to try again.</Alert>
  if (!data.snapshot) return <Alert>Refresh the Monthly sheet during intake to load your bills.</Alert>
  return <Planner source={data.snapshot} plans={data.plans} />
}

function Planner({ source, plans }: { source: MonthlySnapshot; plans: Plans }) {
  const [month, setMonth] = useState(localMonth)
  const [edits, setEdits] = useState<Overrides>(() => plans[month]?.plan ?? {})
  const [invalid, setInvalid] = useState('')
  const queryClient = useQueryClient()
  const save = useMutation({
    ...saveMonthlyMutation(),
    onSuccess: ({ revision }, { body }) => {
      queryClient.setQueryData<MonthlyData>(getMonthlyQueryKey(), old => old && ({
        ...old,
        plans: { ...old.plans, [body.month]: { revision, plan: body.plan } },
      }))
    },
  })
  const { base, cashSource, confirmed, notes, warnings } = defaultPlan(source, plans, month)
  const fields = { ...base, ...edits }
  const summary = totals(fields, source.names.length, confirmed)
  const saved = plans[month]?.plan ?? {}
  const dirty = Object.keys(edits).length !== Object.keys(saved).length ||
    Object.keys(edits).some(key => edits[key] !== saved[key])

  function openMonth(key: string) {
    setMonth(key)
    setEdits(plans[key]?.plan ?? {})
    setInvalid('')
    save.reset()
  }

  function chooseMonth(key: string) {
    if (save.isPending || !/^20\d\d-(0[1-9]|1[0-2])$/.test(key) || key < source.firstMonth) return
    if ((dirty || invalid) && !window.confirm('Discard unsaved changes for this month?')) return
    openMonth(key)
    document.getElementById('monthly')?.scrollIntoView()
  }

  function change(key: string, value: number | boolean | null) {
    save.reset()
    setEdits(current => editField(base, current, key, value))
  }

  function amount(key: string, label: string) {
    const balance = key === 'cash' || key === 'reserve'
    return (
      <CurrencyInput
        id={balance ? key : undefined}
        aria-label={label}
        data-field={key}
        value={fields[key] as number | null}
        min={key === 'cash' ? -10000000000 : 0}
        placeholder={key === 'cash' ? 'Enter balance' : '—'}
        change={value => change(key, value)}
        invalid={bad => setInvalid(bad ? key : '')}
        className={`${inputClass} w-full text-right ${balance ? 'mt-2 text-base' : 'sm:max-w-28'} ${key in edits ? 'border-brand bg-emerald-50' : ''}`}
      />
    )
  }

  function describe(value: number | boolean | null) {
    return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : money(value)
  }

  const bills = source.names.map((name, i) => ({ name, i }))
  type Bill = typeof bills[number]
  const billColumns: TableColumn<Bill>[] = [
    {
      id: 'bill', header: 'Bill', rowHeader: true, value: bill => bill.name,
      headerClassName: 'w-[36%] px-1 py-3 sm:w-[42%]',
      cellClassName: 'font-medium wrap-anywhere max-sm:col-span-3 sm:px-1 sm:py-3',
      cell: ({ name, i }) => (
        <>
          {name}
          <small className={`mt-1 block text-xs font-normal ${source.billDefaults[i].card && !notes[i].startsWith('Statement') ? 'text-amber-800' : 'text-muted'}`}>
            {notes[i]}
          </small>
        </>
      ),
    },
    ...['amount', 'remaining'].map((field): TableColumn<Bill> => ({
      id: field, header: labels[field], numeric: true, value: ({ i }) => fields[field + '-' + i] as number | null,
      headerClassName: 'px-1', cellClassName: 'sm:px-1',
      cell: ({ name, i }) => (
        <>
          <span className="mb-1 block text-left text-xs text-muted sm:hidden">{labels[field]}</span>
          {amount(field + '-' + i, name + ' ' + labels[field])}
        </>
      ),
    })),
    {
      id: 'paid', header: 'Paid', center: true, value: ({ i }) => Number(fields['remaining-' + i] === 0),
      headerClassName: 'w-[15%] px-1 sm:w-[12%]', cellClassName: 'max-sm:pb-1.5',
      cell: ({ name, i }) => {
        const paid = fields['remaining-' + i] === 0
        const disabled = confirmed && fields['amount-' + i] == null && paid
        return (
          <>
            <span className="mb-2 block text-xs text-muted sm:hidden">Paid</span>
            <input type="checkbox" data-field={'paid-' + i} aria-label={name + ' Paid'}
              disabled={disabled} checked={!disabled && paid}
              onChange={event => change('paid-' + i, event.target.checked)} />
          </>
        )
      },
    },
  ]
  const settingsColumns: TableColumn<Bill>[] = [
    { id: 'bill', header: 'Bill', rowHeader: true, value: bill => bill.name, className: 'px-2 py-3 font-medium' },
    ...Object.entries(settings).map(([field, label]): TableColumn<Bill> => ({
      id: field, header: label, center: true, headerClassName: 'px-2',
      value: ({ i }) => Number(fields[field + '-' + i]),
      cell: ({ name, i }) => (
        <input type="checkbox" data-field={field + '-' + i} aria-label={name + ' ' + label}
          checked={Boolean(fields[field + '-' + i])}
          onChange={event => change(field + '-' + i, event.target.checked)} />
      ),
    })),
  ]

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-semibold tracking-tight">Monthly cash</h2>
          <MonthPicker month={month} chooseMonth={chooseMonth} firstMonth={source.firstMonth} disabled={save.isPending} />
        </div>
        <SaveBar id="plan" dirty={dirty} invalid={!!invalid} saving={save.isPending}
          saved={save.isSuccess || Object.keys(saved).length > 0}
          error={save.isError ? saveError(save.error) : undefined}
          undo={() => openMonth(month)} save={() => save.mutate({
            body: { month, plan: edits, revision: plans[month]?.revision ?? 0 },
          })} />
      </div>
      {warnings.length > 0 && <Alert>{warnings.join(' ')}</Alert>}
      <fieldset id="plan-editor" disabled={save.isPending}
        className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(275px,1fr)_minmax(0,2.3fr)]">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-1">
          <CashPosition summary={summary} />
          <Card title="Cash on hand">
            <label className="block text-sm font-semibold">
              Chequing balance{amount('cash', 'Chequing balance')}
              <span id="cash-source" className="mt-1 block text-xs font-normal text-muted">{cashSource}</span>
            </label>
            <label className="mt-4 block text-sm font-semibold">
              Reserve to keep{amount('reserve', 'Reserve to keep')}
            </label>
            <p className="mt-4 text-sm text-muted">Update chequing after a payment clears. Marking a bill paid only clears its remaining amount.</p>
          </Card>
        </div>
        <Card title="Bills" actions={
          <b id="bill-total" className="text-sm">{summary.missingTotal ? 'Known total ' : 'Month total '}{money(summary.total)}</b>
        }>
          <p className="mb-3 text-sm text-muted">The month total follows the history settings. Cash calculations use the amounts still due.</p>
          <DataTable fixed id="bills" label="Bills" rows={bills} columns={billColumns} bodyId="plan-bills"
            rowId={row => row.name} tableClassName="table-fixed [&_thead]:bg-paper [&_thead]:text-xs [&_thead]:text-muted max-sm:[&_thead]:sr-only"
            rowProps={() => ({ className: 'border-b border-line max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] max-sm:items-end max-sm:gap-2 max-sm:py-3' })} />
          <details className="mt-4">
            <summary className="text-sm font-semibold text-brand">Bill settings</summary>
            <p className="my-3 text-sm text-muted">Choose which bills count by the 15th, which count in the month total, and which amounts carry into the next month.</p>
            <DataTable fixed id="bill-settings" label="Bill settings" rows={bills} columns={settingsColumns}
              bodyId="plan-options" rowId={row => row.name} tableClassName="[&_thead]:bg-paper [&_thead]:text-xs [&_thead]:text-muted"
              rowProps={() => ({ className: 'border-b border-line' })} />
          </details>
          {Object.keys(edits).length > 0 && (
            <div id="plan-differences" className="mt-5">
              <h3 className="mb-2 font-semibold">Local overrides</h3>
              <div id="plan-changes" className="space-y-2">
                {Object.entries(edits).map(([key, value]) => {
                  const [field, index] = key.split('-')
                  const name = index == null ? labels[field] : source.names[Number(index)] + ' · ' + labels[field]
                  return (
                    <div key={key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>{name} · {describe(value)}</span>
                      <Button onClick={() => change(key, null)}>Use default {describe(base[key])}</Button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </Card>
      </fieldset>
      <History source={source} plans={plans} selected={month} chooseMonth={chooseMonth} disabled={save.isPending} />
    </>
  )
}

function CashPosition({ summary }: { summary: ReturnType<typeof totals> }) {
  const { endLeft, midLeft, due, mid, incomplete, missingMid } = summary
  return (
    <section aria-live="polite" className="rounded-2xl bg-emerald-950 p-5 text-white sm:p-6">
      <p id="end-label" className="text-sm text-emerald-100">
        {endLeft != null && endLeft < 0 ? 'Shortfall' : 'Left'} after bills and reserve
      </p>
      <strong id="end-left" className={`mt-1 block text-3xl font-semibold tracking-tight ${endLeft != null && endLeft < 0 ? 'text-orange-200' : ''}`}>
        {money(endLeft)}
      </strong>
      <dl className="mt-5 space-y-3 text-sm">
        <div className="flex items-center justify-between gap-2 border-b border-emerald-800 pb-4">
          <dt id="mid-label">{midLeft != null && midLeft < 0 ? 'Shortfall' : 'Left'} by the 15th</dt>
          <dd id="mid-left" className={`font-semibold ${midLeft != null && midLeft < 0 ? 'text-orange-200' : ''}`}>{money(midLeft)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Due by the 15th</dt><dd id="mid-due" className="font-semibold">{money(mid)}{missingMid && ' + ?'}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Still due this month</dt><dd id="end-due" className="font-semibold">{money(due)}{incomplete && ' + ?'}</dd>
        </div>
      </dl>
      {incomplete && <p id="missing-bills" className="mt-3 text-sm text-orange-200">Enter the missing amounts still due to finish the calculation.</p>}
    </section>
  )
}

function History({ source, plans, selected, chooseMonth, disabled }: {
  source: MonthlySnapshot
  plans: Plans
  selected: string
  chooseMonth: (month: string) => void
  disabled: boolean
}) {
  const rows = Object.keys(source.history).sort().reverse().map(month => {
    const outstanding = Object.entries(plans[month]?.plan ?? {}).some(([field, amount]) =>
      field.startsWith('remaining-') && typeof amount === 'number' && amount > 0)
    return {
      month,
      values: source.history[month],
      status: isConfirmed(source, month) ? (outstanding ? 'Balance due' : 'Paid') : undefined,
    }
  })
  type HistoryRow = typeof rows[number]
  const columns: TableColumn<HistoryRow>[] = [
    {
      id: 'month', header: 'Month', rowHeader: true, pin: 'left', descFirst: true, value: row => row.month,
      cell: ({ month }) => (
        <button type="button" className="print-visible font-semibold text-brand hover:underline" aria-current={selected === month}
          disabled={disabled} onClick={() => chooseMonth(month)}>{monthLabel(month)}</button>
      ),
    },
    {
      id: 'status', header: 'Payment status', value: row => row.status, cellClassName: 'payment-status text-right',
      cell: ({ status }) => status ? <StatusBadge status={status} /> : '—',
    },
    amountColumn('total', 'Sheet total', row => row.values[9]),
    ...source.names.map((name, i) => amountColumn<HistoryRow>('bill-' + i, name, row => row.values[i])),
  ]
  return (
    <Card title="Monthly history" actions={source.sheetUrl &&
      <a className="flex items-center gap-2 text-sm" href={source.sheetUrl} target="_blank" rel="noopener noreferrer">
        Open Google Sheet <ExternalLink size={15} aria-hidden />
      </a>
    }>
      <p className="mb-4 text-sm text-muted">
        {source.asOf ? 'Monthly snapshot · ' + source.asOf + '. Local overrides appear in the plan above.'
          : 'Enter your balances and bills above, or import a Monthly sheet to populate history.'}
      </p>
      <DataTable id="history" label="Monthly history" rows={rows} columns={columns} rowId={row => row.month}
        headId="history-head" bodyId="history-body" tableClassName="whitespace-nowrap"
        rowProps={({ month }) => ({
          'data-month': month,
          className: selected === month ? '[&>td]:bg-emerald-50! [&>th]:bg-emerald-50!' : undefined,
        })} />
    </Card>
  )
}
