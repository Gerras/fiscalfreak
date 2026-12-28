import type { Period } from './api/generated'

const currency = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' })
const monthFormat = new Intl.DateTimeFormat('en-CA', { month: 'short', year: 'numeric' })

export function money(cents: number | null | undefined) {
  return cents == null ? '—' : currency.format(cents / 100)
}

export function display(cents: number | null | undefined) {
  return cents == null ? '' : (cents / 100).toFixed(2)
}

export function monthLabel(month: string) {
  return monthFormat.format(new Date(month + '-01T12:00:00'))
}

export function localMonth() {
  const today = new Date()
  return today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0')
}

export function periodChange(periods: Record<string, Period>, month: string, amount: (period: Period) => number) {
  const previous = new Date(month + '-01T00:00:00Z')
  previous.setUTCMonth(previous.getUTCMonth() - 1)
  const prior = periods[previous.toISOString().slice(0, 7)]
  const current = periods[month]
  if (!current?.complete || !prior?.complete) return null
  const before = amount(prior)
  const cents = amount(current) - before
  const percent = before > 0 ? (cents >= 0 ? '+' : '') + (cents / before * 100).toFixed(1) + '%' : ''
  return { cents, percent }
}

export function saveError(error: unknown) {
  if (error && typeof error === 'object' && 'detail' in error &&
      typeof error.detail === 'string' && error.detail.includes('another tab')) {
    return 'Another tab saved changes. Reload before editing again.'
  }
  return 'Save failed. Check your entries and try again.'
}
