import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Dashboard, SpendingTransaction } from "./api/generated";
import { getDashboardOptions } from "./api/generated/@tanstack/react-query.gen";
import { DashboardTabs } from "./components/DashboardTabs";
import { DashboardLayout, SummaryCards } from "./components/SummaryCards";
import { clearTableParams } from "./components/table/tableParams";
import { Alert } from "./components/ui";
import { ImportFiles } from "./fileImport/ImportFiles";
import { DemoSpending } from "./pages/DemoSpending";
import { Monthly } from "./pages/Monthly";
import { Actuals, Recurring } from "./pages/Recurring";
import { Categories, Groceries, Overview } from "./pages/Reports";
import { Review } from "./pages/Review";
import { Savings } from "./pages/Savings";
import { LiveSpending, Spending, type SpendingState, SpendingSummary } from "./pages/Spending";
import { spendingLink } from "./pages/urlFilters";
import { Settings } from "./settings/Settings";
import { Demo } from "./setup/Demo";
import { HouseholdGate } from "./setup/Setup";

const reportTabs = [
  ["overview", "Overview"],
  ["spending", "Spending"],
  ["categories", "Categories"],
  ["groceries", "Groceries"],
  ["budget", "Recurring budget"],
  ["actuals", "Actuals vs budget"],
] as const;

const tabs = [
  ...reportTabs,
  ["monthly", "Monthly"],
  ["savings", "Savings & Investments"],
  ["review", "Review"],
  ["settings", "Settings"],
] as const;

function currentTab() {
  return tabs.find(([id]) => window.location.hash === `#${id}`)?.[0] ?? "overview";
}

/** Use local navigation and only read-only report tabs during the setup preview. */
function DashboardView({ data, preview }: { data: Dashboard; preview?: SpendingTransaction[] }) {
  const [selected, select] = useState(preview ? "overview" : currentTab);
  const months = Object.keys(data.periods).sort();
  const [demoMonth, chooseMonth] = useState(months.at(-1) ?? "");
  const visibleTabs = preview ? reportTabs : tabs;
  const navigation = useRef<HTMLElement>(null);
  const openAttention = useRef<() => void>(null);
  useEffect(() => {
    if (preview) {
      return;
    }
    const change = () => select(currentTab());
    window.addEventListener("hashchange", change);
    window.addEventListener("popstate", change);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("popstate", change);
    };
  }, [preview]);

  /** Keep demo tab changes inside setup, including Overview drill-downs. */
  function selectTab(id: string, month?: string) {
    if (preview) {
      if (month) {
        chooseMonth(month);
      }
      select(visibleTabs.find(([tab]) => tab === id)?.[0] ?? "overview");
    } else if (window.location.hash !== `#${id}`) {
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
    if (!preview) {
      select(currentTab());
    }
    const pinned =
      (navigation.current?.getBoundingClientRect().top ?? Infinity) <= (preview ? 56 : 0);
    requestAnimationFrame(() => {
      if (month || id === "review") {
        document.getElementById(`tab-${id}`)?.focus({ preventScroll: true });
      }
      if (pinned) {
        document.getElementById(id)?.scrollIntoView({ block: "start" });
      }
    });
  }

  /** Open the first page of Needs attention after the user chooses Review transactions. */
  function openImportedReview() {
    selectTab("review");
    openAttention.current?.();
  }

  /** Render shared reports with the live spending query mounted only for a household. */
  function sections(spending?: SpendingState) {
    const pages = {
      overview: (
        <Overview
          data={data}
          active={selected === "overview"}
          openSpending={(month) => selectTab("spending", month)}
        />
      ),
      spending:
        selected === "spending" &&
        (spending ? (
          <Spending state={spending} />
        ) : (
          preview && (
            <DemoSpending
              transactions={preview}
              months={months}
              month={demoMonth}
              chooseMonth={chooseMonth}
            />
          )
        )),
      categories: <Categories data={data} />,
      groceries: <Groceries data={data} />,
      budget: <Recurring forecast={data.forecast} active={selected === "budget"} />,
      actuals: <Actuals data={data} />,
      monthly: <Monthly />,
      savings: <Savings />,
      review: <Review data={data} active={selected === "review"} ref={openAttention} />,
      settings: <Settings active={selected === "settings"} />,
    };

    return (
      <>
        {spending && selected === "spending" ? (
          <SpendingSummary periods={data.periods} state={spending} />
        ) : (
          <SummaryCards data={data} month={selected === "spending" ? demoMonth : undefined} />
        )}
        <nav
          ref={navigation}
          aria-label="Dashboard sections"
          className={`sticky ${preview ? "top-14" : "top-0"} z-20 rounded-xl border border-line bg-white p-1.5 shadow-xs`}
        >
          <DashboardTabs
            tabs={visibleTabs}
            selected={selected}
            reviewCount={data.review_count}
            onSelect={selectTab}
          />
        </nav>
        {visibleTabs.map(([id]) => (
          <div
            id={id}
            key={id}
            role="tabpanel"
            aria-labelledby={`tab-${id}`}
            hidden={selected !== id}
            className={`min-w-0 space-y-4 ${preview ? "scroll-mt-32" : "scroll-mt-20"}`}
          >
            {pages[id]}
          </div>
        ))}
      </>
    );
  }

  return (
    <DashboardLayout
      data={data}
      actions={preview ? undefined : <ImportFiles onReview={openImportedReview} />}
    >
      {preview ? (
        sections()
      ) : (
        <LiveSpending data={data} active={selected === "spending"}>
          {sections}
        </LiveSpending>
      )}
    </DashboardLayout>
  );
}

/** Open the dashboard only after the household meets the setup requirements. */
export function App() {
  return (
    <HouseholdGate
      dashboard={<DashboardPage />}
      renderDemo={(exit) => (
        <Demo exit={exit}>
          {(data) => <DashboardView data={data} preview={data.transactions} />}
        </Demo>
      )}
    />
  );
}

/** Display the dashboard as soon as the initial report is available. */
function DashboardPage() {
  const { data, isPending } = useQuery(getDashboardOptions());
  const unavailable = isPending ? (
    <p role="status">Loading dashboard…</p>
  ) : (
    <Alert>Dashboard unavailable. Check the local database and reload FiscalFreak.</Alert>
  );
  return data ? <DashboardView data={data} /> : <DashboardLayout>{unavailable}</DashboardLayout>;
}
