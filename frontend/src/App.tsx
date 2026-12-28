import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, CircleDollarSign, ClipboardList, ShoppingBasket, Wallet } from 'lucide-react'
import { getDashboardOptions } from './api/generated/@tanstack/react-query.gen'
import type { Dashboard } from './api/generated'
import { Alert, StatCard, StatGrid } from './components/ui'
import { Actuals, Categories, Groceries, Overview, Recurring, Review } from './pages/Reports'
import { Monthly } from './pages/Monthly'
import { Savings } from './pages/Savings'
import { Spending, SpendingSummary, useSpending } from './pages/Spending'
import { spendingLink } from './pages/urlFilters'
import { money, monthLabel } from './utils'

const tabs = [
  ['overview', 'Overview'],
  ['spending', 'Spending'],
  ['categories', 'Categories'],
  ['groceries', 'Groceries'],
  ['budget', 'Recurring budget'],
  ['actuals', 'Actuals vs budget'],
  ['monthly', 'Monthly'],
  ['savings', 'Savings & Investments'],
  ['review', 'Review'],
] as const

function currentTab() {
  return tabs.find(([id]) => window.location.hash === '#' + id)?.[0] ?? 'overview'
}

function SummaryCards({ data }: { data: Dashboard }) {
  const latest = Object.keys(data.periods).sort().at(-1)
  const period = latest ? data.periods[latest] : undefined
  const label = latest ? monthLabel(latest) + (period?.complete ? '' : ' · Partial') : 'No transactions'
  return (
    <StatGrid>
      <StatCard title="Net spending" tone="featured" icon={CircleDollarSign} value={money(period?.total ?? 0)} detail={label} />
      <StatCard title="Groceries" icon={ShoppingBasket} value={money(period?.categories.Groceries ?? 0)} detail={label} />
      <StatCard title="Recurring budget" tone="budget" icon={Wallet} value={money(data.forecast.monthly_equivalent)} detail="Monthly equivalent" />
      <StatCard title="Review queue" tone="review" icon={ClipboardList} value={String(data.review_count)} detail={data.review_count === 1 ? 'Flagged transaction' : 'Flagged transactions'} />
    </StatGrid>
  )
}

function DashboardView({ data }: { data: Dashboard }) {
  const [selected, select] = useState(currentTab)
  const spending = useSpending(data, selected === 'spending')
  const navigation = useRef<HTMLElement>(null)
  useEffect(() => {
    const change = () => select(currentTab())
    window.addEventListener('hashchange', change)
    window.addEventListener('popstate', change)
    return () => {
      window.removeEventListener('hashchange', change)
      window.removeEventListener('popstate', change)
    }
  }, [])
  useEffect(() => {
    const nav = navigation.current
    const active = nav?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!nav || !active) return
    const bounds = active.getBoundingClientRect()
    const frame = nav.getBoundingClientRect()
    if (bounds.left < frame.left + 4 || bounds.right > frame.right - 4) {
      nav.scrollLeft += bounds.left - frame.left - (frame.width - bounds.width) / 2
    }
  }, [selected])

  function selectTab(id: string, month?: string) {
    if (window.location.hash !== '#' + id) {
      const url = new URL(month ? spendingLink(month) : window.location.href, window.location.href)
      if (selected === 'budget') url.searchParams.delete('status')
      if (selected === 'spending') {
        for (const key of ['month', 'category', 'day']) url.searchParams.delete(key)
      }
      url.hash = id
      window.history.pushState(null, '', url)
    }
    select(currentTab())
    if (month) document.getElementById('tab-spending')?.focus({ preventScroll: true })
    if (navigation.current?.getBoundingClientRect().top === 0) {
      navigation.current.scrollIntoView({ block: 'start' })
    }
  }
  function navigate(event: KeyboardEvent<HTMLElement>) {
    const current = tabs.findIndex(([id]) => id === selected)
    const moves: Record<string, number> = {
      ArrowLeft: (current + tabs.length - 1) % tabs.length,
      ArrowRight: (current + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
      ' ': current,
    }
    const index = moves[event.key]
    if (index == null) return
    event.preventDefault()
    const id = tabs[index][0]
    document.getElementById('tab-' + id)?.focus()
    selectTab(id)
  }

  const pages = {
    overview: <Overview data={data} active={selected === 'overview'} openSpending={month => selectTab('spending', month)} />,
    spending: selected === 'spending' && <Spending state={spending} />,
    categories: <Categories data={data} />,
    groceries: <Groceries data={data} />,
    budget: <Recurring forecast={data.forecast} active={selected === 'budget'} />,
    actuals: <Actuals data={data} />,
    monthly: <Monthly />,
    savings: <Savings />,
    review: <Review data={data} />,
  }

  return (
    <>
      {selected === 'spending' ? <SpendingSummary periods={data.periods} state={spending} /> : <SummaryCards data={data} />}
      <nav ref={navigation} role="tablist" aria-label="Dashboard sections" onKeyDown={navigate}
        className="sticky top-0 z-20 flex gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1.5 shadow-xs">
        {tabs.map(([id, label]) => (
          <a key={id} id={'tab-' + id} href={'#' + id} role="tab" aria-controls={id}
            aria-selected={selected === id} tabIndex={selected === id ? 0 : -1}
            onClick={event => {
              if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return
              event.preventDefault()
              selectTab(id)
            }}
            className="flex-1 rounded-lg px-3 py-2.5 text-center text-sm font-semibold whitespace-nowrap text-muted hover:bg-paper aria-selected:bg-brand aria-selected:text-white">
            {label}{id === 'review' && ' (' + data.review_count + ')'}
          </a>
        ))}
      </nav>
      {tabs.map(([id]) => (
        <div id={id} key={id} role="tabpanel" aria-labelledby={'tab-' + id} hidden={selected !== id}
          className="min-w-0 space-y-4 scroll-mt-20">
          {pages[id]}
        </div>
      ))}
    </>
  )
}

export function App() {
  const { data, isPending } = useQuery(getDashboardOptions())
  return (
    <main className="mx-auto max-w-[1400px] space-y-5 px-3 py-5 sm:px-7 sm:py-7 lg:px-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img src="/assets/fiscalfreak.png" alt="" width="64" height="64" className="size-14 object-contain sm:size-16" />
          <div>
            <h1 className="text-3xl leading-none font-extrabold tracking-tighter">
              Fiscal<span className="text-brand">Freak</span>
            </h1>
            <p className="mt-1 text-xs font-medium text-muted sm:text-sm">Get weirdly into your finances.</p>
          </div>
        </div>
        {data && <p className="flex items-center gap-2 text-xs text-muted sm:text-sm">
          <CalendarDays size={16} aria-hidden />
          {data.cycle_day ? `Estimated cycles (day ${data.cycle_day})` : 'Calendar months'} · Transaction dates
          <span className="rounded-md border border-line bg-white px-2 py-1 text-xs font-semibold">CAD</span>
        </p>}
      </header>
      {data ? <DashboardView data={data} /> : isPending
        ? <p role="status">Loading dashboard…</p>
        : <Alert>Dashboard unavailable. Check the local database and run setup if you recently updated FiscalFreak.</Alert>}
    </main>
  )
}
