import { screen } from "@testing-library/react";
import type { ContributionDraft, OnboardingDraft } from "../src/api/generated";
import {
  createSavingsOnboardingDraft,
  createSavingsSectionDraft,
  installReview,
} from "./finishFixtures";
import * as PlanDriver from "./planDriver";

/** Open the savings page with earlier questions answered and optional saved transfers. */
export async function openSavings(draft: Partial<OnboardingDraft> = {}) {
  const { user, saves, saveAndResume } = await PlanDriver.open(
    "savings",
    createSavingsOnboardingDraft(draft),
  );

  /** Enter a transfer between accounts, including the outstanding portion. */
  async function addContribution({
    name,
    sourceId,
    destinationId,
    due,
    amount,
    remaining,
  }: Omit<ContributionDraft, "id">) {
    await user.click(PlanDriver.button("Add savings transfer"));
    const row = PlanDriver.addedRow(/^Savings transfer \d+$/);
    await user.type(row.getByLabelText("What are you saving for?"), name);
    await user.selectOptions(row.getByLabelText("From account"), sourceId);
    await user.selectOptions(row.getByLabelText(/To account/), destinationId);
    await user.type(row.getByLabelText(/Transfer date/), due);
    await user.type(row.getByLabelText(/Total to save/), amount);
    await user.type(row.getByLabelText(/Still to transfer/), remaining);
    return row;
  }

  return { user, saves, saveAndResume, addContribution };
}

/** Start with a saved reserve and wait for the review to show its acknowledgement. */
export async function openShortfall({ failOnce = false } = {}) {
  const { revisions, requests } = installReview({ failOnce });
  const { user, saves } = await PlanDriver.open(
    "review",
    createSavingsOnboardingDraft({
      savings: createSavingsSectionDraft({ reserve: "3500" }),
    }),
  );
  const acknowledgement = await screen.findByLabelText(/I understand/);

  /** Change the reserve and wait for the revised review. */
  async function reviseReserve(value: string) {
    await user.click(PlanDriver.button("Edit savings"));
    const reserve = await screen.findByLabelText(/Cash reserve/);
    await user.clear(reserve);
    await user.type(reserve, value);
    await user.click(PlanDriver.button("Continue"));
    return screen.findByLabelText(/I understand/);
  }

  return { user, saves, acknowledgement, reviseReserve, revisions, requests };
}

/** Reach the retry state through a failed submission of an acknowledged review. */
export async function openFailedFinish() {
  const review = await openShortfall({ failOnce: true });
  await review.user.click(review.acknowledgement);
  await review.user.click(PlanDriver.button("Finish setup"));
  const error = await screen.findByText(/Could not finish setup/);
  return { ...review, error };
}
