import { useRef, useState } from "react";
import type { SettingsPlan, SettingsUpdate } from "../api/generated";
import { Button } from "../components/ui";
import { useAppForm } from "../forms/form";
import { AccountsFields } from "../setup/AccountsFields";
import { BillsPage } from "../setup/BillsPage";
import { HouseholdFields } from "../setup/HouseholdFields";
import { IncomePage } from "../setup/IncomePage";
import { normalizeDraft, type PlanDraft } from "../setup/planDraft";
import { SavedPlanContext } from "../setup/SavedPlanContext";
import { SavingsPage } from "../setup/SavingsPage";
import { SectionError } from "../setup/Section";
import { ServicesPage } from "../setup/ServicesPage";
import { validatePlan } from "../setup/validatePlan";

/** Keep the section discriminator paired with its own values in the API payload. */
const edits = {
  household: (draft: PlanDraft) => ({ section: "household", values: draft.household }),
  accounts: (draft: PlanDraft) => ({ section: "accounts", values: draft.accounts }),
  income: (draft: PlanDraft) => ({ section: "income", values: draft.income }),
  bills: (draft: PlanDraft) => ({ section: "bills", values: draft.bills }),
  services: (draft: PlanDraft) => ({ section: "services", values: draft.services }),
  savings: (draft: PlanDraft) => ({ section: "savings", values: draft.savings }),
} satisfies Record<SettingsUpdate["edit"]["section"], (draft: PlanDraft) => SettingsUpdate["edit"]>;

/** Check dependent links using the same savings answer the server derives on account edits. */
function validate(draft: PlanDraft, section: SettingsUpdate["edit"]["section"]) {
  if (section === "accounts") {
    const existing = draft.accounts.some((account) => account.kind === "savings");
    return validatePlan({
      ...draft,
      savings: { ...draft.savings, existing: existing ? "listed" : "none" },
    })?.message;
  }
  return validatePlan(draft)?.message;
}

/** Mount one section of a complete plan while retaining the original values for saved controls. */
export default function SectionEditor({
  section,
  saved,
  busy,
  blocked,
  onSave,
  onCancel,
}: {
  section: SettingsUpdate["edit"]["section"];
  saved: SettingsPlan;
  busy: boolean;
  blocked: boolean;
  onSave: (body: SettingsUpdate) => void;
  onCancel: () => void;
}) {
  const [original] = useState(() => normalizeDraft(saved.plan));
  const element = useRef<HTMLFormElement>(null);
  const form = useAppForm({
    defaultValues: original,
    validators: { onSubmit: ({ value }) => validate(value, section) },
    onSubmitInvalid: () => {
      element.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-section-error]')
        ?.focus();
    },
    onSubmit: ({ value }) => onSave({ revision: saved.revision, edit: edits[section](value) }),
  });
  const { accounts, household, bills } = original;
  const props = { form, accounts, firstMonth: household.firstMonth };

  return (
    <form
      ref={element}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !blocked) {
          void form.handleSubmit();
        }
      }}
    >
      <SavedPlanContext.Provider value={original}>
        <fieldset disabled={busy} className="min-w-0">
          {section === "household" && <HouseholdFields form={form} fields="household" />}
          {section === "accounts" && (
            <AccountsFields form={form} fields={{ accounts: "accounts" }} />
          )}
          {section === "income" && <IncomePage {...props} fields="income" />}
          {section === "bills" && <BillsPage {...props} fields="bills" />}
          {section === "services" && (
            <ServicesPage {...props} fields="services" bills={bills.rows} />
          )}
          {section === "savings" && <SavingsPage {...props} fields="savings" />}
          <form.Subscribe selector={(state) => state.errors}>
            {(errors) => <SectionError errors={errors} />}
          </form.Subscribe>
        </fieldset>
      </SavedPlanContext.Provider>
      <div className="mt-5 flex justify-between gap-2 border-t border-line pt-4">
        <Button disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button primary type="submit" disabled={busy || blocked}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
