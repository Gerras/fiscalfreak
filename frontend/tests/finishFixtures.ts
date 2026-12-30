import { HttpResponse, http } from "msw";
import type {
  AccountDraft,
  ContributionDraft,
  FinishedPlan,
  FinishRequest,
  OnboardingDraft,
  OnboardingReview,
  ReviewAccount,
  SavingsSectionDraft,
} from "../src/api/generated";
import {
  createAccountDraft,
  createBillsSectionDraft,
  createIncomeSectionDraft,
  createOnboardingDraft,
  createServicesSectionDraft,
} from "./planFixtures";
import { server } from "./server";

/** Create a dated savings balance outside spending cash. */
export function createSavingsAccountDraft(overrides: Partial<AccountDraft> = {}): AccountDraft {
  return createAccountDraft({
    name: "Nest",
    id: "nest",
    kind: "savings",
    spending: false,
    balance: "1200",
    ...overrides,
  });
}

/** Create a completed transfer from Everyday to Nest. */
export function createContributionDraft(
  overrides: Partial<ContributionDraft> = {},
): ContributionDraft {
  return {
    id: "saving",
    name: "Save",
    sourceId: "bank",
    destinationId: "nest",
    due: "2027-03-20",
    amount: "200",
    remaining: "0",
    ...overrides,
  };
}

/** Create an explicit savings answer with a zero reserve by default. */
export function createSavingsSectionDraft(
  overrides: Partial<SavingsSectionDraft> = {},
): SavingsSectionDraft {
  return {
    existing: "none",
    answer: overrides.rows?.length ? "listed" : "none",
    reserve: "0",
    rows: [],
    ...overrides,
  };
}

/** Create a draft ready for Savings with the preceding sections answered. */
export function createSavingsOnboardingDraft(
  overrides: Partial<OnboardingDraft> = {},
): OnboardingDraft {
  return createOnboardingDraft({
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft(),
    services: createServicesSectionDraft(),
    ...overrides,
  });
}

/** Create the spending account shown in the review. */
export function createReviewAccount(overrides: Partial<ReviewAccount> = {}): ReviewAccount {
  return {
    spending: true,
    verified: true,
    balance_cents: 300000,
    as_of: "2027-03-10",
    known_remaining_cents: 0,
    available_cents: 300000,
    shortfall_cents: 0,
    ...overrides,
  };
}

/** Create a review where the reserve exceeds available cash by $500. */
export function createOnboardingReview(
  overrides: Partial<OnboardingReview> = {},
): OnboardingReview {
  return {
    revision: 1,
    month: "2027-03",
    income: [],
    costs: [],
    obligations: [],
    accounts: { bank: createReviewAccount() },
    income_cents: 0,
    costs_cents: 0,
    planned_savings_cents: 0,
    forecast_cents: 0,
    balance_cents: 300000,
    reserve_cents: 350000,
    known_bills_cents: 0,
    known_remaining_bills_cents: 0,
    remaining_savings_cents: 0,
    available_cents: -50000,
    shortfall_cents: 50000,
    awaiting_statements: [],
    requires_acknowledgement: true,
    ...overrides,
  };
}

/** Create a receipt for a saved cash-only plan. */
export function createFinishedPlan(overrides: Partial<FinishedPlan> = {}): FinishedPlan {
  return {
    name: "Cedar",
    accounts: 1,
    bills: 0,
    services: 0,
    awaiting_statements: 0,
    ...overrides,
  };
}

/** Serve a synthetic shortfall and capture the revisions approved by the user. */
export function installReview({ failOnce = false } = {}) {
  const revisions: number[] = [];
  const requests: FinishRequest[] = [];
  server.use(
    http.get("/api/onboarding/review", ({ request }) => {
      const revision = Number(new URL(request.url).searchParams.get("revision"));
      revisions.push(revision);
      return HttpResponse.json(createOnboardingReview({ revision }));
    }),
    http.put("/api/onboarding/finish", async ({ request }) => {
      requests.push((await request.json()) as FinishRequest);
      if (failOnce && requests.length === 1) {
        return HttpResponse.json({ detail: "Busy" }, { status: 503 });
      }
      return HttpResponse.json(createFinishedPlan());
    }),
  );
  return { revisions, requests };
}
