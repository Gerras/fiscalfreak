import { useContext, useId, useState } from "react";
import type { HouseholdDraft } from "../api/generated";
import { Select } from "../components/ui";
import { withFieldGroup } from "../forms/form";
import { SavedPlanContext } from "./SavedPlanContext";

/** Match the reporting cycle to days present in every month. */
export function cycleDay({ value }: { value: string }) {
  if (value && !/^(?:0?[1-9]|1\d|2[0-8])$/.test(value)) {
    return "Enter a day from 1 to 28.";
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
  /** Recover the grouping choice from the saved day and clear it when returning to months. */
  render: function HouseholdForm({ group }) {
    const saved = useContext(SavedPlanContext);
    const groupingId = useId();
    const [custom, setCustom] = useState(() => !!group.getFieldValue("cycleDay"));
    return (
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
          {(field) =>
            saved ? (
              <field.TextField label="First planning month" readOnly />
            ) : (
              <field.DateField monthOnly label="First planning month" maxLength={16} />
            )
          }
        </group.AppField>
        <div className="grid items-start gap-3 rounded-xl border border-line p-4 sm:col-span-2 sm:grid-cols-2">
          <label htmlFor={groupingId} className="grid gap-1 text-sm font-medium">
            How should we group spending?
            <Select
              id={groupingId}
              value={custom ? "custom" : "calendar"}
              onChange={(event) => {
                const useCustom = event.currentTarget.value === "custom";
                setCustom(useCustom);
                if (!useCustom) {
                  group.setFieldValue("cycleDay", "");
                }
              }}
            >
              <option value="calendar">Calendar months</option>
              <option value="custom">Custom</option>
            </Select>
          </label>
          {custom && (
            <group.AppField
              name="cycleDay"
              validators={{
                onChange: ({ value }) =>
                  value ? cycleDay({ value }) : "Enter the day your cycle ends.",
              }}
            >
              {(field) => <field.TextField label="Cycle end day (1–28)" digitsOnly maxLength={2} />}
            </group.AppField>
          )}
          <p className="text-sm text-muted sm:col-span-2">
            {custom
              ? "For example, a cycle ending on the 17th runs from the 18th of the previous month through the 17th."
              : "Each month runs from the first day through the last day."}
          </p>
        </div>
      </div>
    );
  },
});
