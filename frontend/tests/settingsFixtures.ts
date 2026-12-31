import { HttpResponse, http } from "msw";
import type { SettingsPlan, SettingsUpdate } from "../src/api/generated";
import { createSavingsOnboardingDraft, createSavingsSectionDraft } from "./finishFixtures";
import {
  createBillDraft,
  createBillsSectionDraft,
  createIncomeDraft,
  createIncomeSectionDraft,
  createServiceDraft,
  createServicesSectionDraft,
} from "./planFixtures";
import { server } from "./server";

/** Give Settings a completed plan with a single spending account and known costs. */
export function createSettingsPlan(overrides: Partial<SettingsPlan> = {}): SettingsPlan {
  return {
    revision: 4,
    plan: createSavingsOnboardingDraft({
      income: createIncomeSectionDraft({ rows: [createIncomeDraft()] }),
      bills: createBillsSectionDraft({ rows: [createBillDraft()] }),
      services: createServicesSectionDraft({ rows: [createServiceDraft()] }),
      savings: createSavingsSectionDraft({ reserve: "500.00" }),
    }),
    readOnlyReason: null,
    archivedAccounts: [],
    overrides: {},
    ...overrides,
  };
}

/** Record submitted sections and return the next revision unless a different tab saved first. */
export function installSettings(initial: SettingsPlan, currentRevision = initial.revision) {
  let state = initial;
  const saves: SettingsUpdate[] = [];
  server.use(
    http.get("/api/settings/plan", () => HttpResponse.json(state)),
    http.put("/api/settings/plan", async ({ request }) => {
      const update = (await request.json()) as SettingsUpdate;
      saves.push(update);
      if (update.revision !== currentRevision) {
        return HttpResponse.json(
          { detail: "This plan was updated in another tab." },
          { status: 409 },
        );
      }
      const { section, values } = update.edit;
      state = {
        ...state,
        revision: update.revision + 1,
        plan: { ...state.plan, [section]: values },
      };
      currentRevision = state.revision;
      return HttpResponse.json(state);
    }),
  );
  return saves;
}
