const storageKey = 'fiscalfreak.budget.status'

export function restoreBudgetStatus(statuses: string[]) {
  const url = new URL(window.location.href)
  let status = url.searchParams.get('status') ?? ''
  if (!statuses.includes(status)) {
    try {
      status = window.localStorage.getItem(storageKey) ?? ''
    } catch {
      status = ''
    }
  }
  if (!statuses.includes(status)) status = ''
  saveBudgetStatus(status)
  return status
}

export function saveBudgetStatus(status: string) {
  const url = new URL(window.location.href)
  if (status) url.searchParams.set('status', status)
  else url.searchParams.delete('status')
  if (url.href !== window.location.href) {
    window.history.replaceState(window.history.state, '', url)
  }
  try {
    if (status) window.localStorage.setItem(storageKey, status)
    else window.localStorage.removeItem(storageKey)
  } catch {
    // The URL still works when browser storage is blocked.
  }
}
