import type { RefObject } from "react";
import type { FinishedPlan, OnboardingState } from "../api/generated";
import { Brand } from "../components/Brand";
import { Alert, Button } from "../components/ui";
import { AccountsFields } from "./AccountsFields";
import { validateAccounts } from "./accountDraft";
import { BillsPage } from "./BillsPage";
import { HouseholdFields } from "./HouseholdFields";
import { IncomePage } from "./IncomePage";
import { Progress } from "./Progress";
import { validateBills, validateIncome, validateServices } from "./planDraft";
import { ReviewPage } from "./ReviewPage";
import { SavingsPage, validateSavings } from "./SavingsPage";
import { Section, SectionError } from "./Section";
import { ServicesPage } from "./ServicesPage";
import { useWizard } from "./useWizard";

const titles = {
  household: "Make this plan yours",
  accounts: "Where do you keep your money?",
  income: "Income",
  bills: "Bills and obligations",
  services: "Recurring expenses",
  savings: "Savings and reserve",
  review: "Review your plan",
};

const routes = {
  income: { back: "accounts", next: "bills", validate: validateIncome },
  bills: { back: "income", next: "services", validate: validateBills },
  services: { back: "bills", next: "savings", validate: validateServices },
  savings: { back: "services", next: "review", validate: validateSavings },
} as const;

/** Keep one form mounted through review and completion. */
export default function Wizard({
  initial,
  guard,
  onFinish,
  onExit,
}: {
  initial: OnboardingState;
  guard: RefObject<(() => void) | null>;
  onFinish: (plan: FinishedPlan) => void;
  onExit: () => void;
}) {
  const {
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
    error,
  } = useWizard(initial, guard, onFinish, onExit);

  return (
    <main className="mx-auto max-w-[1100px] space-y-5 px-3 py-5 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Brand />
        <div className="flex flex-wrap items-center gap-3">
          <span role="status" className="text-sm text-muted">
            {busy ? "Saving…" : status}
          </span>
          <Button disabled={busy} onClick={() => void persist(page, true)}>
            Save and exit
          </Button>
        </div>
      </header>
      {blocked && <Alert>Use Save and exit to keep your edits before leaving setup.</Alert>}
      {error && <Alert>{error}</Alert>}
      <div className="grid items-start gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
        <Progress page={page} />
        <section className="min-w-0 space-y-5 rounded-2xl border border-line bg-white p-4 shadow-xs sm:p-7">
          <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold tracking-tight">
            {titles[page]}
          </h2>
          {issue?.page === page && <SectionError errors={[issue.message]} />}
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
                  pending={busy}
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
              validators={{ onSubmit: ({ value }) => validateAccounts(value) }}
              onGroupSubmit={() => persist("income")}
              onGroupSubmitInvalid={focusError}
            >
              {(group) => (
                <Section
                  section={section}
                  submit={group.handleSubmit}
                  pending={busy}
                  back={() => void persist("household")}
                >
                  <AccountsFields form={form} fields={{ accounts: "accounts" }} />
                  <SectionError errors={group.state.meta.errors} />
                </Section>
              )}
            </form.FormGroup>
          )}
          {(page === "income" || page === "bills" || page === "services" || page === "savings") && (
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
                  pending={busy}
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
                  {page === "savings" && (
                    <SavingsPage
                      form={form}
                      fields="savings"
                      accounts={form.state.values.accounts}
                      firstMonth={form.state.values.household.firstMonth}
                    />
                  )}
                  <SectionError errors={group.state.meta.errors} />
                </Section>
              )}
            </form.FormGroup>
          )}
          {page === "review" && (
            <form
              ref={section}
              onSubmit={(event) => {
                event.preventDefault();
                if (!busy && !dirty) {
                  void form.handleSubmit();
                }
              }}
            >
              {review.isPending && <p role="status">Calculating your plan…</p>}
              {review.isError && (
                <Alert>
                  {review.error.detail}
                  <Button onClick={() => void review.refetch()}>Try again</Button>
                </Alert>
              )}
              {plan && (
                <ReviewPage
                  draft={form.state.values}
                  plan={plan}
                  pending={busy}
                  edit={(target) => void persist(target)}
                />
              )}
              {plan?.requires_acknowledgement && (
                <div className="mt-4 rounded-xl bg-amber-50 p-4">
                  <form.AppField name="acknowledged">
                    {(field) => (
                      <field.CheckboxField label="I understand the missing information or shortfall." />
                    )}
                  </form.AppField>
                </div>
              )}
              <div className="mt-5 flex justify-between gap-2 border-t border-line pt-4">
                <Button disabled={busy} onClick={() => void persist("savings")}>
                  Back
                </Button>
                <form.Subscribe selector={(state) => state.values.acknowledged}>
                  {(acknowledged) => (
                    <Button
                      primary
                      type="submit"
                      disabled={
                        busy || dirty || !plan || (plan.requires_acknowledgement && !acknowledged)
                      }
                    >
                      Finish setup
                    </Button>
                  )}
                </form.Subscribe>
              </div>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
