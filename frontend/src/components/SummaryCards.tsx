import {
  CalendarDays,
  CircleDollarSign,
  ClipboardList,
  ShoppingBasket,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Dashboard } from "../api/generated";
import { money, monthLabel } from "../utils";
import { Brand } from "./Brand";
import { StatCard, StatGrid } from "./ui";

/** Keep dashboard actions on the right and reporting details below the brand. */
export function DashboardLayout({
  data,
  actions,
  children,
}: {
  data?: Dashboard;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto max-w-[1400px] space-y-5 px-3 py-5 sm:px-7 sm:py-7 lg:px-10">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Brand compact={Boolean(actions)} />
        {actions && <div className="ml-auto">{actions}</div>}
        {data && (
          <p className="flex basis-full items-center gap-2 text-xs text-muted sm:text-sm">
            <CalendarDays size={16} aria-hidden />
            {data.cycle_day ? `Estimated cycles (day ${data.cycle_day})` : "Calendar months"} ·
            Transaction dates
            <span className="rounded-md border border-line bg-white px-2 py-1 text-xs font-semibold">
              CAD
            </span>
          </p>
        )}
      </header>
      {children}
    </main>
  );
}

/** Show the selected demo period or the newest household report. */
export function SummaryCards({ data, month }: { data: Dashboard; month?: string }) {
  const latest = month ?? Object.keys(data.periods).sort().at(-1);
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
