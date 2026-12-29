import { useStore } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { FinishedPlan, OnboardingState, ReviewIssue } from "../api/generated";
import {
  getDashboardQueryKey,
  getMonthlyQueryKey,
  getOnboardingQueryKey,
  getOnboardingReviewOptions,
  getSavingsQueryKey,
} from "../api/generated/@tanstack/react-query.gen";
import { useAppForm } from "../forms/form";
import { newHousehold } from "./HouseholdFields";
import { normalizeDraft } from "./planDraft";
import { complete, saveDraft } from "./setupRequests";
import { useNavigationGuard } from "./useNavigationGuard";
import { validatePlan } from "./validatePlan";

/** Own the form and serialize saves for the lifetime of this visit. */
export function useWizard(
  initial: OnboardingState,
  guard: RefObject<(() => void) | null>,
  onFinish: (plan: FinishedPlan) => void,
) {
  const [saved, setSaved] = useState(() => ({
    ...initial,
    draft: normalizeDraft(initial.draft ?? { household: newHousehold, accounts: [] }),
  }));
  const [page, setPage] = useState(initial.page === "finish" ? "review" : initial.page);
  const [issue, setIssue] = useState<ReviewIssue>();
  const client = useQueryClient();
  const save = useMutation({ mutationFn: saveDraft });
  const finish = useMutation({ mutationFn: complete });
  const pending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLFormElement>(null);
  const review = useQuery({
    ...getOnboardingReviewOptions({ query: { revision: saved.revision } }),
    enabled: page === "review",
    retry: false,
    staleTime: Infinity,
  });
  const plan = review.data && "month" in review.data ? review.data : undefined;

  /** Bring an earlier invalid answer back into view. */
  const correct = useCallback((problem: ReviewIssue) => {
    setIssue(problem);
    setPage(problem.page);
  }, []);

  /** Move focus to an actionable field or the section-level error after validation. */
  const focusError = useCallback(() => {
    const field = section.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"], [data-section-error]',
    );
    (field ?? heading.current)?.focus();
  }, []);

  const form = useAppForm({
    defaultValues: { ...saved.draft, acknowledged: false },
    validators: {
      onSubmit: ({ value }) =>
        validatePlan(value)?.message ||
        (plan?.requires_acknowledgement && !value.acknowledged
          ? "Acknowledge the missing information or shortfall."
          : undefined),
    },
    onSubmitInvalid: ({ value }) => {
      const problem = validatePlan(value);
      if (problem) {
        correct(problem);
      } else {
        focusError();
      }
    },
    onSubmit: async ({ value }) => {
      if (pending.current || !plan || plan.revision !== saved.revision) {
        return;
      }
      pending.current = true;
      try {
        const result = await finish.mutateAsync({
          revision: saved.revision,
          acknowledged: value.acknowledged,
        });
        // Editors take their initial state on mount. A background refetch arrives too late.
        client.removeQueries({ queryKey: getDashboardQueryKey() });
        client.removeQueries({ queryKey: getMonthlyQueryKey() });
        client.removeQueries({ queryKey: getSavingsQueryKey() });
        guard.current = null;
        onFinish(result);
        await client.cancelQueries({ queryKey: getOnboardingQueryKey() });
        client.setQueryData(getOnboardingQueryKey(), {
          state: "established",
          revision: 0,
          page: "household",
          draft: null,
        } satisfies OnboardingState);
        await client.invalidateQueries({ refetchType: "none" });
      } catch {
        // Release the lock only for retries. A successful finish unmounts this wizard.
        pending.current = false;
      }
    },
  });
  const dirty = useStore(
    form.store,
    ({ values }) =>
      values.household !== saved.draft.household ||
      values.accounts !== saved.draft.accounts ||
      values.income !== saved.draft.income ||
      values.bills !== saved.draft.bills ||
      values.services !== saved.draft.services ||
      values.savings !== saved.draft.savings,
  );
  const busy = save.isPending || finish.isPending || finish.isSuccess;
  const blocked = useNavigationGuard(guard, dirty || busy);

  useEffect(() => {
    if (page === "review" && review.data && "page" in review.data) {
      correct(review.data);
    }
  }, [page, review.data, correct]);

  useEffect(() => {
    if (issue?.page === page) {
      void form.validateAllFields("submit").then(focusError);
    } else {
      heading.current?.focus();
    }
  }, [page, issue, form, focusError]);

  /** Save a snapshot without retaining an acknowledgement across edits or resumed sessions. */
  async function persist(next: OnboardingState["page"], exit = false) {
    if (pending.current) {
      return;
    }
    pending.current = true;
    finish.reset();
    if (form.state.values.acknowledged) {
      form.setFieldValue("acknowledged", false);
    }
    const snapshot = form.state.values;
    const { acknowledged: _, ...draft } = snapshot;
    try {
      const result = await save.mutateAsync({ revision: saved.revision, page: next, draft });
      setSaved({ ...result, draft });
      await client.cancelQueries({ queryKey: getOnboardingQueryKey() });
      client.setQueryData(getOnboardingQueryKey(), result);
      if (form.state.values === snapshot) {
        setIssue(undefined);
        if (exit) {
          guard.current = null;
          window.location.hash = "overview";
        } else if (next !== "finish") {
          setPage(next);
        }
      }
    } catch {
      // The mutation exposes the error and the form retains the user's entries.
    } finally {
      pending.current = false;
    }
  }

  let status = saved.revision === 0 ? "Not saved yet" : "Saved on PC";
  if (dirty) {
    status = "Unsaved edits";
  }
  return {
    form,
    page,
    review,
    plan,
    issue,
    heading,
    section,
    persist,
    focusError,
    blocked,
    busy,
    dirty,
    status,
    error: save.error?.message ?? finish.error?.message,
  };
}
