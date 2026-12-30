import { HttpResponse, http } from "msw";
import type {
  AccountDraft,
  BillDraft,
  DraftUpdate,
  IncomeDraft,
  OnboardingDraft,
  OnboardingState,
  ServiceDraft,
} from "../src/api/generated";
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

export const none = { answer: "none" as const, rows: [] };

export const pay: IncomeDraft = {
  id: "salary",
  name: "Pay",
  accountId: "bank",
  amount: "2500.00",
  frequency: "twice-monthly",
  day: "15",
  secondDay: "31",
  payday: "",
};

export const internet: BillDraft = {
  id: "home-internet",
  name: "Internet",
  fundingId: "bank",
  frequency: "monthly",
  due: "2027-03-18",
  amount: "80",
  remaining: "0",
  estimated: false,
  cardIds: [],
  awaitingStatement: false,
};

export const cloud: BillDraft = {
  ...internet,
  name: "Cloud",
  id: "cloud",
  frequency: "annual",
  amount: "120",
  due: "2027-07-01",
  remaining: "",
};

export const cards = [bank, visa, { ...visa, id: "extra", name: "Extra" }];

export const statement: BillDraft = {
  ...internet,
  id: "statement",
  name: "Visa",
  frequency: "",
  cardIds: ["visa"],
  amount: "",
  remaining: "",
  due: "",
  awaitingStatement: true,
};

export const tv: ServiceDraft = {
  id: "tv",
  name: "TV",
  paymentId: "bank",
  billId: "",
  frequency: "monthly",
  amount: "20",
  due: "2027-03-15",
  remaining: "20",
  estimated: false,
};

export const storage: ServiceDraft = {
  ...tv,
  name: "Storage",
  id: "storage",
  billId: cloud.id,
  paymentId: "",
  frequency: "",
  amount: "",
  due: "",
  remaining: "",
};

/** Serve an isolated saved draft and record the wizard's revisioned updates. */
export function installDraft(page: OnboardingState["page"], draft: Partial<OnboardingDraft>) {
  let state: OnboardingState = {
    state: "draft",
    revision: 1,
    page,
    draft: {
      household: { name: "Cedar", firstMonth: "2027-03", cycleDay: "" },
      accounts: [bank],
      ...draft,
    },
  };
  const saves: DraftUpdate[] = [];
  server.use(
    http.get("/api/onboarding", () => HttpResponse.json(state)),
    http.put("/api/onboarding/draft", async ({ request }) => {
      const body = (await request.json()) as DraftUpdate;
      saves.push(body);
      if (body.revision !== state.revision) {
        return HttpResponse.json({ detail: "Conflict" }, { status: 409 });
      }
      state = { ...body, state: "draft", revision: body.revision + 1 };
      return HttpResponse.json(state);
    }),
  );
  return saves;
}
