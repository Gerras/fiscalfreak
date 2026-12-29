import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import type { MonthlyData, OnboardingState } from "../src/api/generated";
import { cafe, dashboard, market, page, review, savings, summary } from "./fixtures";

export const server = setupServer(
  http.get("/api/onboarding", () =>
    HttpResponse.json({
      state: "established",
      revision: 0,
      page: "household",
      draft: null,
    } satisfies OnboardingState),
  ),
  http.get("/api/dashboard", () => HttpResponse.json(dashboard)),
  http.get("/api/monthly", () =>
    HttpResponse.json({ snapshot: null, plans: {} } satisfies MonthlyData),
  ),
  http.get("/api/savings", () => HttpResponse.json(savings)),
  http.get("/api/review", () => HttpResponse.json(review)),
  http.get("/api/spending/summary", () => HttpResponse.json(summary)),
  http.get("/api/spending/transactions", () => HttpResponse.json(page([cafe, market]))),
);
