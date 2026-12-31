import { HttpResponse, http } from "msw";
import type {
  AccountDraft,
  BillDraft,
  BillsSectionDraft,
  DraftUpdate,
  HouseholdDraft,
  IncomeDraft,
  IncomeSectionDraft,
  OnboardingDraft,
  OnboardingState,
  ServiceDraft,
  ServicesSectionDraft,
} from "../src/api/generated";
import { server } from "./server";

/** Create a household for the March planning scenarios. */
export function createHouseholdDraft(overrides: Partial<HouseholdDraft> = {}): HouseholdDraft {
  return { name: "Cedar", firstMonth: "2027-03", cycleDay: "", ...overrides };
}

/** Create an everyday spending account with a dated opening balance. */
export function createAccountDraft(overrides: Partial<AccountDraft> = {}): AccountDraft {
  return {
    id: "bank",
    name: "Everyday",
    kind: "chequing",
    institution: "",
    provider: "",
    lastFour: "",
    spending: true,
    balance: "3000",
    balanceDate: "2027-03-10",
    closingDay: "",
    dueDay: "",
    ...overrides,
  };
}

/** Create a card without a spending balance. */
export function createCardDraft(overrides: Partial<AccountDraft> = {}): AccountDraft {
  return createAccountDraft({
    id: "visa",
    name: "Visa",
    kind: "card",
    spending: false,
    balance: "",
    balanceDate: "",
    ...overrides,
  });
}

/** Create a twice-monthly deposit into the default account. */
export function createIncomeDraft(overrides: Partial<IncomeDraft> = {}): IncomeDraft {
  return {
    id: "salary",
    name: "Pay",
    accountId: "bank",
    amount: "2500.00",
    frequency: "twice-monthly",
    day: "15",
    secondDay: "31",
    payday: "",
    ...overrides,
  };
}

/** Create a paid monthly bill with its own card list. */
export function createBillDraft(overrides: Partial<BillDraft> = {}): BillDraft {
  return {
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
    ...overrides,
  };
}

/** Create a statement awaiting its amount and due date. */
export function createStatementDraft(overrides: Partial<BillDraft> = {}): BillDraft {
  return createBillDraft({
    id: "statement",
    name: "Visa",
    frequency: "",
    cardIds: ["visa"],
    amount: "",
    remaining: "",
    due: "",
    awaitingStatement: true,
    ...overrides,
  });
}

/** Create a standalone service paid from the default account. */
export function createServiceDraft(overrides: Partial<ServiceDraft> = {}): ServiceDraft {
  return {
    id: "tv",
    name: "TV",
    paymentId: "bank",
    billId: "",
    frequency: "monthly",
    amount: "20",
    due: "2027-03-15",
    remaining: "20",
    estimated: false,
    ...overrides,
  };
}

/** Create a service that inherits its cost and schedule from a bill. */
export function createLinkedServiceDraft(overrides: Partial<ServiceDraft> = {}): ServiceDraft {
  return createServiceDraft({
    id: "storage",
    name: "Storage",
    billId: "home-internet",
    paymentId: "",
    frequency: "",
    amount: "",
    due: "",
    remaining: "",
    ...overrides,
  });
}

/** Create a completed income answer, including an explicit choice of no income. */
export function createIncomeSectionDraft(
  overrides: Partial<IncomeSectionDraft> = {},
): IncomeSectionDraft {
  return { answer: overrides.rows?.length ? "listed" : "none", rows: [], ...overrides };
}

/** Create a completed bills answer from the supplied rows. */
export function createBillsSectionDraft(
  overrides: Partial<BillsSectionDraft> = {},
): BillsSectionDraft {
  return { answer: overrides.rows?.length ? "listed" : "none", rows: [], ...overrides };
}

/** Create a completed recurring services answer from the supplied rows. */
export function createServicesSectionDraft(
  overrides: Partial<ServicesSectionDraft> = {},
): ServicesSectionDraft {
  return { answer: overrides.rows?.length ? "listed" : "none", rows: [], ...overrides };
}

/** Create a resumable draft with later questions unanswered. */
export function createOnboardingDraft(overrides: Partial<OnboardingDraft> = {}): OnboardingDraft {
  return { household: createHouseholdDraft(), accounts: [createAccountDraft()], ...overrides };
}

/** Create an isolated saved revision for the onboarding API. */
export function createOnboardingState(overrides: Partial<OnboardingState> = {}): OnboardingState {
  return {
    state: "draft",
    revision: 1,
    page: "income",
    draft: createOnboardingDraft(),
    ...overrides,
  };
}

/** Serve an isolated saved draft and record the wizard's revisioned updates. */
export function installDraft(page: OnboardingState["page"], draft: Partial<OnboardingDraft>) {
  let state = createOnboardingState({ page, draft: createOnboardingDraft(draft) });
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
