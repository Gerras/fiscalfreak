import { useStore } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState } from "react";
import { type DraftUpdate, type OnboardingState, saveOnboardingDraft } from "../api/generated";
import { getOnboardingQueryKey } from "../api/generated/@tanstack/react-query.gen";
import { Brand } from "../components/Brand";
import { Alert, Button } from "../components/ui";
import { useAppForm } from "../forms/form";
import { AccountsFields } from "./AccountsFields";
import { BillsPage } from "./BillsPage";
import { HouseholdFields, newHousehold } from "./HouseholdFields";
import { IncomePage } from "./IncomePage";
import { Progress } from "./Progress";
import { normalizeDraft, validateBills, validateIncome, validateServices } from "./planDraft";
import { Section, SectionError } from "./Section";
import { ServicesPage } from "./ServicesPage";
import { useNavigationGuard } from "./useNavigationGuard";

const titles = {
  household: "Make this plan yours",
  accounts: "Where do you keep your money?",
  income: "Income",
  bills: "Bills and obligations",
  services: "Recurring expenses",
  savings: "Savings and reserve",
};

const routes = {
  income: { back: "accounts", next: "bills", validate: validateIncome },
  bills: { back: "income", next: "services", validate: validateBills },
  services: { back: "bills", next: "savings", validate: validateServices },
} as const;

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
    draft: normalizeDraft(initial.draft ?? { household: newHousehold, accounts: [] }),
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
                  <SectionError errors={group.state.meta.errors} />
                </Section>
              )}
            </form.FormGroup>
          )}
          {(page === "income" || page === "bills" || page === "services") && (
            <form.FormGroup
              key={page}
              name={page}
              validators={{ onSubmit: () => routes[page].validate(form.state.values) }}
              onGroupSubmit={() => persist(routes[page].next)}
              onGroupSubmitInvalid={focusError}
            >
              {(group) => (
                <Section
                  section={section}
                  submit={group.handleSubmit}
                  pending={save.isPending}
                  back={() => void persist(routes[page].back)}
                >
                  {page === "income" && (
                    <IncomePage
                      form={form}
                      fields="income"
                      accounts={form.state.values.accounts}
                      firstMonth={form.state.values.household.firstMonth}
                    />
                  )}
                  {page === "bills" && (
                    <BillsPage
                      form={form}
                      fields="bills"
                      accounts={form.state.values.accounts}
                      firstMonth={form.state.values.household.firstMonth}
                    />
                  )}
                  {page === "services" && (
                    <ServicesPage
                      form={form}
                      fields="services"
                      accounts={form.state.values.accounts}
                      firstMonth={form.state.values.household.firstMonth}
                      bills={form.state.values.bills.rows}
                    />
                  )}
                  <SectionError errors={group.state.meta.errors} />
                </Section>
              )}
            </form.FormGroup>
          )}
          {page === "savings" && (
            <>
              <p className="text-muted">Your draft is saved. Savings and reserve come next.</p>
              <Button disabled={save.isPending} onClick={() => void persist("services")}>
                Back
              </Button>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
