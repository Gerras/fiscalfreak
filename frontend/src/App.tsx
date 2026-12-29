import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  CircleDollarSign,
  ClipboardList,
  ShoppingBasket,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Dashboard } from "./api/generated";
import { getDashboardOptions } from "./api/generated/@tanstack/react-query.gen";
import { Brand } from "./components/Brand";
import { DashboardTabs } from "./components/DashboardTabs";
import { clearTableParams } from "./components/table/tableParams";
import { Alert, StatCard, StatGrid } from "./components/ui";
import { Monthly } from "./pages/Monthly";
import { Actuals, Recurring } from "./pages/Recurring";
import { Categories, Groceries, Overview } from "./pages/Reports";
import { Review } from "./pages/Review";
import { Savings } from "./pages/Savings";
import { Spending, SpendingSummary, useSpending } from "./pages/Spending";
import { spendingLink } from "./pages/urlFilters";
import { Setup, SetupLink } from "./setup/Setup";
import { money, monthLabel } from "./utils";

const tabs = [
  ["overview", "Overview"],
  ["spending", "Spending"],
  ["categories", "Categories"],
  ["groceries", "Groceries"],
  ["budget", "Recurring budget"],
  ["actuals", "Actuals vs budget"],
  ["monthly", "Monthly"],
  ["savings", "Savings & Investments"],
  ["review", "Review"],
] as const;

function currentTab() {
  return tabs.find(([id]) => window.location.hash === `#${id}`)?.[0] ?? "overview";
}

function SummaryCards({ data }: { data: Dashboard }) {
  const latest = Object.keys(data.periods).sort().at(-1);
  const period = latest ? data.periods[latest] : undefined;
  const label = latest
    ? monthLabel(latest) + (period?.complete ? "" : " · Partial")
    : "No transactions";
  return (
    <StatGrid>
      <StatCard
        title="Net spending"
        tone="featured"
        icon={CircleDollarSign}
        value={money(period?.total ?? 0)}
        detail={label}
      />
      <StatCard
        title="Groceries"
        icon={ShoppingBasket}
        value={money(period?.categories.Groceries ?? 0)}
        detail={label}
      />
      <StatCard
        title="Recurring budget"
        tone="budget"
        icon={Wallet}
        value={money(data.forecast.monthly_equivalent)}
        detail="Monthly equivalent"
      />
      <StatCard
        title="Review queue"
        tone="review"
        icon={ClipboardList}
        value={String(data.review_count)}
        detail={data.review_count === 1 ? "Flagged transaction" : "Flagged transactions"}
      />
    </StatGrid>
  );
}

function DashboardView({ data }: { data: Dashboard }) {
  const [selected, select] = useState(currentTab);
  const spending = useSpending(data, selected === "spending");
  const navigation = useRef<HTMLElement>(null);
  useEffect(() => {
    const change = () => select(currentTab());
    window.addEventListener("hashchange", change);
    window.addEventListener("popstate", change);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("popstate", change);
    };
  }, []);

  function selectTab(id: string, month?: string) {
    if (window.location.hash !== `#${id}`) {
      const url = new URL(month ? spendingLink(month) : window.location.href, window.location.href);
      if (selected === "budget") {
        url.searchParams.delete("status");
      }
      if (selected === "spending") {
        for (const key of ["month", "category", "day"]) {
          url.searchParams.delete(key);
        }
      }
      clearTableParams(url.searchParams);
      url.hash = id;
      window.history.pushState(null, "", url);
    }
    select(currentTab());
    const pinned = navigation.current?.getBoundingClientRect().top === 0;
    requestAnimationFrame(() => {
      if (month) {
        document.getElementById("tab-spending")?.focus({ preventScroll: true });
      }
      if (pinned) {
        document.getElementById(id)?.scrollIntoView({ block: "start" });
      }
    });
  }

  const pages = {
    overview: (
      <Overview
        data={data}
        active={selected === "overview"}
        openSpending={(month) => selectTab("spending", month)}
      />
    ),
    spending: selected === "spending" && <Spending state={spending} />,
    categories: <Categories data={data} />,
    groceries: <Groceries data={data} />,
    budget: <Recurring forecast={data.forecast} active={selected === "budget"} />,
    actuals: <Actuals data={data} />,
    monthly: <Monthly />,
    savings: <Savings />,
    review: <Review data={data} active={selected === "review"} />,
  };

  return (
    <>
      {selected === "spending" ? (
        <SpendingSummary periods={data.periods} state={spending} />
      ) : (
        <SummaryCards data={data} />
      )}
      <nav
        ref={navigation}
        aria-label="Dashboard sections"
        className="sticky top-0 z-20 rounded-xl border border-line bg-white p-1.5 shadow-xs"
      >
        <DashboardTabs
          tabs={tabs}
          selected={selected}
          reviewCount={data.review_count}
          onSelect={selectTab}
        />
      </nav>
      {tabs.map(([id]) => (
        <div
          id={id}
          key={id}
          role="tabpanel"
          aria-labelledby={`tab-${id}`}
          hidden={selected !== id}
          className="min-w-0 space-y-4 scroll-mt-20"
        >
          {pages[id]}
        </div>
      ))}
    </>
  );
}

/** Route setup independently of the dashboard report and its tab selection. */
export function App() {
  const [setup, setSetup] = useState(window.location.hash === "#setup");
  const guard = useRef<(() => void) | null>(null);
  useEffect(() => {
    /** Check for unsaved setup edits before changing the active view. */
    function update() {
      const next = window.location.hash === "#setup";
      if (!next && guard.current) {
        window.history.replaceState(null, "", "#setup");
        guard.current();
        return;
      }
      setSetup(next);
    }
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return setup ? <Setup guard={guard} fallback={<DashboardPage />} /> : <DashboardPage />;
}

/** Display the dashboard as soon as the initial report is available. */
function DashboardPage() {
  const { data, isPending } = useQuery(getDashboardOptions());
  const unavailable = isPending ? (
    <p role="status">Loading dashboard…</p>
  ) : (
    <Alert>
      Dashboard unavailable. Check the local database and run setup if you recently updated
      FiscalFreak.
    </Alert>
  );
  return (
    <main className="mx-auto max-w-[1400px] space-y-5 px-3 py-5 sm:px-7 sm:py-7 lg:px-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Brand />
        <SetupLink />
        {data && (
          <p className="flex items-center gap-2 text-xs text-muted sm:text-sm">
            <CalendarDays size={16} aria-hidden />
            {data.cycle_day ? `Estimated cycles (day ${data.cycle_day})` : "Calendar months"} ·
            Transaction dates
            <span className="rounded-md border border-line bg-white px-2 py-1 text-xs font-semibold">
              CAD
            </span>
          </p>
        )}
      </header>
      {data ? <DashboardView data={data} /> : unavailable}
    </main>
  );
}
