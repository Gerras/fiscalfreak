import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { AccountDraft, DraftUpdate, OnboardingState } from "../src/api/generated";
import { renderPage } from "./render";
import { server } from "./server";

export const bank: AccountDraft = {
  id: "bank",
  name: "Everyday",
  kind: "chequing",
  institution: "",
  lastFour: "",
  spending: true,
  balance: "3000",
  balanceDate: "2027-03-10",
  closingDay: "",
  dueDay: "",
};
export const visa: AccountDraft = {
  ...bank,
  id: "visa",
  name: "Visa",
  kind: "card",
  spending: false,
  balance: "",
  balanceDate: "",
};
const household = { name: "Cedar", firstMonth: "2027-03", cycleDay: "" };

/** Resume at Income using a legacy draft and record the wizard's subsequent saves. */
export async function openPlan(accounts: AccountDraft[] = [bank]) {
  let state: OnboardingState = {
    state: "draft",
    revision: 1,
    page: "income",
    draft: { household, accounts },
  };
  const saves: DraftUpdate[] = [];
  server.use(
    http.get("/api/onboarding", () => HttpResponse.json(state)),
    http.put("/api/onboarding/draft", async ({ request }) => {
      const body = (await request.json()) as DraftUpdate;
      saves.push(body);
      state = { ...body, state: "draft", revision: body.revision + 1 };
      return HttpResponse.json(state);
    }),
  );
  const { user } = renderPage("/#setup");
  await screen.findByRole("heading", { name: "Income" });
  return { user, saves };
}

/** Locate a wizard action by its visible label. */
export function button(name: string) {
  return screen.getByRole("button", { name });
}
