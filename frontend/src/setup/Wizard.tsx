import { useStore } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { type DraftUpdate, type OnboardingState, saveOnboardingDraft } from "../api/generated";
import { getOnboardingQueryKey } from "../api/generated/@tanstack/react-query.gen";
import { Brand } from "../components/Brand";
import { Alert, Button } from "../components/ui";
import { useAppForm } from "../forms/form";
import { AccountsFields } from "./AccountsFields";
import { HouseholdFields, newHousehold } from "./HouseholdFields";
import { Progress } from "./Progress";
import { useNavigationGuard } from "./useNavigationGuard";

const titles = {
  household: "Make this plan yours",
  accounts: "Where do you keep your money?",
  income: "Income",
};

/** Share keyboard submission and navigation across input pages. */
function Section({
  children,
  section,
  submit,
  back,
  pending,
}: {
  children: ReactNode;
  section: RefObject<HTMLFormElement | null>;
  submit: () => Promise<void>;
  back: () => void;
  pending: boolean;
}) {
  return (
    <form
      ref={section}
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void submit();
        }
      }}
    >
      {children}
      <div className="mt-5 flex justify-between gap-2 border-t border-line pt-4">
        <Button disabled={pending} onClick={back}>
          Back
        </Button>
        <Button primary type="submit" disabled={pending}>
          Continue
        </Button>
      </div>
    </form>
  );
}

/** Distinguish a revision conflict by HTTP status without depending on server wording. */
async function saveDraft(body: DraftUpdate) {
  const { data, response } = await saveOnboardingDraft({ body });
  if (!data) {
    throw new Error(
      response?.status === 409
        ? "Another tab changed this household. Your edits are still here. Review the latest draft in another tab before reloading."
        : "Could not save your draft. Your edits are still here. Try again.",
    );
  }
  return data;
}

/** Own the draft for the lifetime of this visit, independent of background refetches. */
export default function Wizard({
  initial,
  guard,
}: {
  initial: OnboardingState;
  guard: RefObject<(() => void) | null>;
}) {
  const [saved, setSaved] = useState(() => ({
    ...initial,
    draft: initial.draft ?? { household: newHousehold, accounts: [] },
  }));
  const [page, setPage] = useState(initial.page);
  const form = useAppForm({ defaultValues: saved.draft });
  const client = useQueryClient();
  const save = useMutation({ mutationFn: saveDraft });
  const pending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLFormElement>(null);
  const dirty = useStore(form.store, (state) => state.values !== saved.draft);
  const blocked = useNavigationGuard(guard, dirty || save.isPending);

  useEffect(() => {
    if (heading.current?.textContent === titles[page]) {
      heading.current.focus();
    }
  }, [page]);

  /** Save exactly the submitted snapshot. A newer edit keeps the current page open. */
  async function persist(next: OnboardingState["page"], exit = false) {
    if (pending.current) {
      return;
    }
    pending.current = true;
    const draft = form.state.values;
    try {
      const result = await save.mutateAsync({ revision: saved.revision, page: next, draft });
      setSaved({ ...result, draft });
      await client.cancelQueries({ queryKey: getOnboardingQueryKey() });
      client.setQueryData(getOnboardingQueryKey(), result);
      if (form.state.values === draft) {
        if (exit) {
          guard.current = null;
          window.location.hash = "overview";
        } else {
          setPage(next);
        }
      }
    } catch {
      // The mutation exposes the error and the form retains the user's entries.
    } finally {
      pending.current = false;
    }
  }

  /** Move focus to an actionable field or the section-level error after validation. */
  function focusError() {
    section.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-section-error]')
      ?.focus();
  }

  let status = saved.revision === 0 ? "Not saved yet" : "Saved on PC";
  if (dirty) {
    status = "Unsaved edits";
  }

  return (
    <main className="mx-auto max-w-[1100px] space-y-5 px-3 py-5 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Brand />
        <div className="flex flex-wrap items-center gap-3">
          <span role="status" className="text-sm text-muted">
            {save.isPending ? "Saving…" : status}
          </span>
          <Button disabled={save.isPending} onClick={() => void persist(page, true)}>
            Save and exit
          </Button>
        </div>
      </header>
      {blocked && <Alert>Use Save and exit to keep your edits before leaving setup.</Alert>}
      {save.isError && <Alert>{save.error.message}</Alert>}
      <div className="grid items-start gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
        <Progress page={page} />
        <section className="min-w-0 space-y-5 rounded-2xl border border-line bg-white p-4 shadow-xs sm:p-7">
          <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold tracking-tight">
            {titles[page]}
          </h2>
          {page === "household" && (
            <form.FormGroup
              name="household"
              onGroupSubmit={() => persist("accounts")}
              onGroupSubmitInvalid={focusError}
            >
              {(group) => (
                <Section
                  section={section}
                  submit={group.handleSubmit}
                  pending={save.isPending}
                  back={() => void persist("household", true)}
                >
                  <HouseholdFields form={form} fields="household" />
                </Section>
              )}
            </form.FormGroup>
          )}
          {page === "accounts" && (
            <form.FormGroup
              name="accounts"
              validators={{
                onSubmit: ({ value }) =>
                  value.some((account) => account.spending && account.kind !== "card")
                    ? undefined
                    : "Include at least one account in available cash.",
              }}
              onGroupSubmit={() => persist("income")}
              onGroupSubmitInvalid={focusError}
            >
              {(group) => (
                <Section
                  section={section}
                  submit={group.handleSubmit}
                  pending={save.isPending}
                  back={() => void persist("household")}
                >
                  <AccountsFields form={form} fields={{ accounts: "accounts" }} />
                  {group.state.meta.errors.length > 0 && (
                    <p
                      role="alert"
                      data-section-error
                      tabIndex={-1}
                      className="mt-3 text-sm text-red-700"
                    >
                      {group.state.meta.errors.join(" ")}
                    </p>
                  )}
                </Section>
              )}
            </form.FormGroup>
          )}
          {page === "income" && (
            <>
              <p className="text-muted">
                Your household and accounts are saved. Income is the next step.
              </p>
              <Button disabled={save.isPending} onClick={() => void persist("accounts")}>
                Back
              </Button>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
