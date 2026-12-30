import { createFormHook, createFormHookContexts } from "@tanstack/react-form";
import { type ReactNode, useId } from "react";
import { inputClass, Select } from "../components/ui";
import { BalanceInput } from "./BalanceInput";
import { Calendar, type CalendarOptions } from "./Calendar";

const { formContext, fieldContext, useFieldContext } = createFormHookContexts();

/** Connect a visible label and any validation messages to a single control. */
function useControl<T>(serverError?: string) {
  const field = useFieldContext<T>();
  const id = useId();
  const errors = field.state.meta.errors.filter(
    (error): error is string => typeof error === "string",
  );
  const error = serverError ?? [...new Set(errors)].join(" ");
  const control = {
    id,
    onBlur: field.handleBlur,
    "aria-invalid": !!error,
    "aria-describedby": error ? `${id}-error` : undefined,
  };
  return { field, control, error };
}

/** Keep the error announcement adjacent to its labelled input. */
function ErrorMessage({ id, error }: { id: string; error: string }) {
  return (
    <span id={`${id}-error`} className="text-sm text-red-700" role="alert">
      {error}
    </span>
  );
}

/** Preserve the raw draft for text, currency and calendar inputs. */
function TextField({
  label,
  decimal,
  maxLength,
  digitsOnly,
  error: serverError,
}: {
  label: string;
  decimal?: boolean;
  maxLength?: number;
  digitsOnly?: boolean;
  error?: string;
}) {
  const { field, control, error } = useControl<string>(serverError);
  const inputMode = decimal ? "decimal" : "text";
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={control.id} className="text-sm font-medium">
        {label}
      </label>
      <input
        {...control}
        className={inputClass}
        maxLength={maxLength}
        inputMode={digitsOnly ? "numeric" : inputMode}
        value={field.state.value}
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (!digitsOnly || /^\d*$/.test(value)) {
            field.handleChange(value);
          }
        }}
      />
      <ErrorMessage id={control.id} error={error} />
    </div>
  );
}

/** Display account balances as currency while keeping the original decimal string in the form. */
function BalanceField({ allowOverdraft }: { allowOverdraft: boolean }) {
  const { field, control, error } = useControl<string>();
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={control.id} className="text-sm font-medium">
        Opening balance (CAD)
      </label>
      <BalanceInput {...control} value={field.state.value} change={field.handleChange} />
      {(allowOverdraft || field.state.value.startsWith("-")) && (
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            checked={field.state.value.startsWith("-")}
            onChange={(event) =>
              field.handleChange(
                event.currentTarget.checked ? `-${field.state.value}` : field.state.value.slice(1),
              )
            }
          />
          Overdrawn
        </label>
      )}
      <ErrorMessage id={control.id} error={error} />
    </div>
  );
}

/** Edit CAD as text so incomplete decimals survive blur and validation. */
function CadField({
  label,
  error,
  maxLength,
}: {
  label: string;
  error?: string;
  maxLength?: number;
}) {
  return <TextField label={`${label} (CAD)`} decimal error={error} maxLength={maxLength} />;
}

/** Let users pick a date or keep an unfinished ISO value in their saved draft. */
function DateField({
  label,
  maxLength,
  ...options
}: CalendarOptions & { label: string; maxLength?: number }) {
  const { field, control, error } = useControl<string>();
  const labelId = `${control.id}-label`;
  return (
    <div className="grid min-w-0 gap-1">
      <label id={labelId} htmlFor={control.id} className="text-sm font-medium">
        {label} ({options.monthOnly ? "YYYY-MM" : "YYYY-MM-DD"})
      </label>
      <div className="relative">
        <input
          {...control}
          className={`${inputClass} w-full pr-10`}
          maxLength={maxLength}
          value={field.state.value}
          onChange={(event) => field.handleChange(event.currentTarget.value)}
        />
        <Calendar
          {...options}
          labelId={labelId}
          value={field.state.value}
          choose={field.handleChange}
        />
      </div>
      <ErrorMessage id={control.id} error={error} />
    </div>
  );
}

/** Use the option's stable ID as the selected value. */
function SelectField({ label, children }: { label: string; children: ReactNode }) {
  const { field, control, error } = useControl<string>();
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={control.id} className="text-sm font-medium">
        {label}
      </label>
      <Select
        {...control}
        value={field.state.value}
        onChange={(event) => field.handleChange(event.currentTarget.value)}
      >
        {children}
      </Select>
      <ErrorMessage id={control.id} error={error} />
    </div>
  );
}

/** Confirm a single applicable answer while keeping an unanswered draft distinct. */
function ConfirmField({ label, answer }: { label: string; answer: string }) {
  const { field, control, error } = useControl<string>();
  return (
    <div className="grid gap-1">
      <label htmlFor={control.id} className="flex items-center gap-2 text-sm font-medium">
        <input
          {...control}
          type="checkbox"
          checked={field.state.value === answer}
          onChange={(event) => field.handleChange(event.currentTarget.checked ? answer : "")}
        />
        {label}
      </label>
      <ErrorMessage id={control.id} error={error} />
    </div>
  );
}

/** Bind a boolean choice and its validation message to a native checkbox. */
function CheckboxField({ label }: { label: string }) {
  const { field, control, error } = useControl<boolean>();
  return (
    <div className="grid gap-1">
      <label htmlFor={control.id} className="flex items-center gap-2 text-sm font-medium">
        <input
          {...control}
          type="checkbox"
          checked={field.state.value}
          onChange={(event) => field.handleChange(event.currentTarget.checked)}
        />
        {label}
      </label>
      <ErrorMessage id={control.id} error={error} />
    </div>
  );
}

export const { useAppForm, withFieldGroup } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: {
    TextField,
    BalanceField,
    CadField,
    DateField,
    SelectField,
    CheckboxField,
    ConfirmField,
  },
  formComponents: {},
});
