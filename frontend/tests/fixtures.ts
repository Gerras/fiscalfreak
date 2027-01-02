import type {
  Dashboard,
  Period,
  ReviewPage,
  SavingsData,
  SpendingSummary,
  SpendingTransaction,
  TransactionPage,
} from "../src/api/generated";

/** Fill in the unchanged fields when a test varies only one part of a period. */
export function period(overrides: Partial<Period> = {}): Period {
  return {
    start: "2026-01-01",
    end: "2026-01-31",
    total: 0,
    complete: true,
    categories: {},
    merchants: {},
    groceries: {},
    excluded: {},
    charges: 0,
    refunds: 0,
    pending: 0,
    ...overrides,
  };
}

const categories = { Groceries: 2200, Dining: 900 };
const merchants = { "Maple Market": 2200, "Sunny Cafe": 900 };
const service = {
  category: "Subscriptions",
  frequency: "monthly",
  amount: 500,
  actual_by_period: { "2026-01": 500 },
};
export const dashboard: Dashboard = {
  periods: {
    "2025-12": period({ start: "2025-12-01", end: "2025-12-31", total: 2000, charges: 2000 }),
    "2026-01": period({
      complete: false,
      total: 3100,
      charges: 3100,
      categories,
      merchants,
      groceries: { "Maple Market": 2200 },
      excluded: { "Card payment": -5000 },
    }),
  },
  forecast: {
    as_of: "2026-01-10",
    monthly: 500,
    annual: 0,
    quarterly: 0,
    annual_monthly_equivalent: 0,
    quarterly_monthly_equivalent: 0,
    ending_monthly: 0,
    monthly_after_ending: 500,
    monthly_equivalent: 500,
    items: [
      { ...service, name: "Cloud Radio", status: "active", forecast_active: true },
      {
        ...service,
        name: "Old Radio",
        status: "cancelled",
        forecast_active: false,
        actual_by_period: {},
      },
    ],
  },
  coverage: { Wallet: [["2026-01-01", "2026-01-10"]] },
  review_count: 1,
  cycle_day: null,
  net: 5100,
};
export const market: SpendingTransaction = {
  id: "market",
  merchant: "Maple Market",
  description: "Fresh fruit",
  category: "Groceries",
  date: "2026-01-02",
  amount: 2200,
  account: "Wallet",
  kind: "purchase",
  status: "posted",
};
export const cafe: SpendingTransaction = {
  ...market,
  id: "cafe",
  merchant: "Sunny Cafe",
  description: "Tea and lunch",
  category: "Dining",
  date: "2026-01-05",
  amount: 900,
  account: "Card",
};
export const summary: SpendingSummary = {
  period: "2026-01",
  daily: { [market.date]: 2200, [cafe.date]: 900 },
  accounts: ["Wallet", "Card"],
  categories,
  merchants,
  day_matches: {},
  transaction_count: 2,
  largest: market,
};

/** Supply a single page, with optional server metadata for pagination scenarios. */
export function page(
  items: SpendingTransaction[],
  overrides: Partial<TransactionPage> = {},
): TransactionPage {
  return {
    page: 1,
    page_size: 25,
    total_count: items.length,
    total_pages: 1,
    items,
    filtered_net_cents: items.reduce((sum, row) => sum + row.amount, 0),
    ...overrides,
  };
}
export const review: ReviewPage = {
  attention_count: 1,
  pending_count: 0,
  page: 1,
  page_size: 25,
  total_pages: 1,
  total_count: 1,
  items: [
    {
      id: "review",
      account: "Visa",
      description: "Mystery charge",
      review_reason: "Check category",
      date: "2026-01-03",
      amount: 375,
    },
  ],
};
export const savings: SavingsData = {
  revision: 2,
  plan: {
    accounts: [{ name: "Wallet", amount: 80000 }],
    allocations: [{ name: "Trip", amount: 12500 }],
  },
};
