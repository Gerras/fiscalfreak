import {
  type DraftUpdate,
  type FinishRequest,
  finishOnboarding,
  saveOnboardingDraft,
} from "../api/generated";

const conflict =
  "Another tab changed this household. Your edits are still here. Review the latest draft in another tab before reloading.";

/** Distinguish a revision conflict by HTTP status without depending on server wording. */
export async function saveDraft(body: DraftUpdate) {
  const { data, response } = await saveOnboardingDraft({ body });
  if (!data) {
    throw new Error(
      response?.status === 409
        ? conflict
        : "Could not save your draft. Your edits are still here. Try again.",
    );
  }
  return data;
}

/** Submit only the revision and the user's decision about this specific review. */
export async function complete(body: FinishRequest) {
  const { data, response } = await finishOnboarding({ body });
  if (!data) {
    throw new Error(
      response?.status === 409
        ? conflict
        : "Could not finish setup. Your draft is saved. Try again.",
    );
  }
  return data;
}
