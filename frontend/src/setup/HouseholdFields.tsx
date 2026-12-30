import type { HouseholdDraft } from "../api/generated";
import { withFieldGroup } from "../forms/form";

/** Match the reporting cycle to days present in every month. */
export function cycleDay({ value }: { value: string }) {
  if (value && !/^(?:0?[1-9]|1\d|2[0-8])$/.test(value)) {
    return "Enter a day from 1 to 28 or leave this blank for calendar months.";
  }
}

/** Validate the complete month while keeping partial text available to save. */
export function planningMonth({ value }: { value: string }) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || value.startsWith("0000-")) {
    return "Enter the first planning month as YYYY-MM.";
  }
}

export const newHousehold: HouseholdDraft = {
  name: "My household",
  firstMonth: "",
  cycleDay: "",
};

/** Edit the household display name and reporting period as a single section. */
export const HouseholdFields = withFieldGroup({
  defaultValues: newHousehold,
  render: ({ group }) => (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <group.AppField
          name="name"
          validators={{
            onChange: ({ value }) => (value.trim() ? undefined : "Enter a household name."),
          }}
        >
          {(field) => <field.TextField label="Household name" maxLength={120} />}
        </group.AppField>
      </div>
      <div>
        <p className="mb-1 text-sm font-medium">Currency</p>
        <p className="rounded-lg bg-paper px-3 py-2 text-sm">Canadian dollar (CAD)</p>
      </div>
      <group.AppField name="firstMonth" validators={{ onChange: planningMonth }}>
        {(field) => <field.TextField label="First planning month (YYYY-MM)" maxLength={16} />}
      </group.AppField>
      <fieldset className="grid min-w-0 gap-2 rounded-xl border border-line p-4 sm:col-span-2">
        <legend className="px-1 font-medium">How should we group spending?</legend>
        <p className="text-sm text-muted">
          Leave the day blank for calendar months. For a custom cycle, choose the day each cycle
          ends.
        </p>
        <group.AppField name="cycleDay" validators={{ onChange: cycleDay }}>
          {(field) => <field.TextField label="Cycle end day (1–28)" maxLength={8} />}
        </group.AppField>
      </fieldset>
    </div>
  ),
});
