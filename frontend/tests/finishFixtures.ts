import { HttpResponse, http } from "msw";
import type {
  AccountDraft,
  ContributionDraft,
  FinishedPlan,
  FinishRequest,
  OnboardingReview,
} from "../src/api/generated";
import { bank, none } from "./planFixtures";
import { server } from "./server";

export const nest: AccountDraft = {
  ...bank,
  name: "Nest",
  id: "nest",
  kind: "savings",
  spending: false,
  balance: "1200",
};

export const transfer: ContributionDraft = {
  id: "saving",
  name: "Save",
  sourceId: "bank",
  destinationId: "nest",
  due: "2027-03-20",
  amount: "200",
  remaining: "0",
};

export const noObligations = { income: none, bills: none, services: none };

/** Serve a synthetic shortfall and capture the revisions approved by the user. */
export function installReview({ failOnce = false } = {}) {
  const revisions: number[] = [];
  const requests: FinishRequest[] = [];
  server.use(
    http.get("/api/onboarding/review", ({ request }) => {
      const revision = Number(new URL(request.url).searchParams.get("revision"));
      revisions.push(revision);
      return HttpResponse.json({
        revision,
        month: "2027-03",
        income: [],
        costs: [],
        obligations: [],
        accounts: {
          bank: {
            spending: true,
            verified: true,
            balance_cents: 300000,
            as_of: "2027-03-10",
            known_remaining_cents: 0,
            available_cents: 300000,
            shortfall_cents: 0,
          },
        },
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
      } satisfies OnboardingReview);
    }),
    http.put("/api/onboarding/finish", async ({ request }) => {
      requests.push((await request.json()) as FinishRequest);
      if (failOnce && requests.length === 1) {
        return HttpResponse.json({ detail: "Busy" }, { status: 503 });
      }
      return HttpResponse.json({
        name: "Cedar",
        accounts: 1,
        bills: 0,
        services: 0,
        awaiting_statements: 0,
      } satisfies FinishedPlan);
    }),
  );
  return { revisions, requests };
}
