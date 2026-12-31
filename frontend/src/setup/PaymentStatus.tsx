import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cadToCents, planAmount } from "../forms/drafts";

const statuses = ["Unpaid", "Paid", "Partly paid"] as const;

/** Recover existing answers from the stored amount without changing a saved draft. */
function paymentStatus(amount: string, remaining: string) {
  if (!remaining) {
    return "";
  }
  const cents = cadToCents(remaining);
  if (cents === 0) {
    return "Paid";
  }
  return cents != null && cents === cadToCents(amount) ? "Unpaid" : "Partly paid";
}

/** Store a deliberate answer as the cash still due, including zero for a paid bill. */
export function PaymentStatus({
  amount,
  remaining,
  change,
  invalid,
  children,
  monthly,
}: {
  amount: string;
  remaining: string;
  change: (value: string) => void;
  invalid: boolean;
  children: ReactNode;
  monthly?: boolean;
}) {
  const name = useId();
  const [status, setStatus] = useState(() => paymentStatus(amount, remaining));
  const previousAmount = useRef(amount);
  // Keep an explicit Unpaid choice through edits, including clearing and retyping the total.
  useEffect(() => {
    if (previousAmount.current !== amount && status === "Unpaid") {
      change(amount);
    }
    previousAmount.current = amount;
  }, [amount, status, change]);
  const missing = invalid && !status;
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-1 text-sm font-medium">
        Payment status{monthly && " for this month"}
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {statuses.map((choice) => (
          <label
            key={choice}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 py-2 text-sm has-checked:border-brand has-checked:bg-emerald-50 has-checked:text-brand has-disabled:opacity-50"
          >
            <input
              type="radio"
              className="accent-brand"
              name={name}
              checked={choice === status}
              disabled={
                choice === "Unpaid" && (!!planAmount({ value: amount }) || cadToCents(amount) === 0)
              }
              aria-invalid={missing}
              aria-describedby={missing ? `${name}-error` : undefined}
              onChange={() => {
                setStatus(choice);
                change({ Unpaid: amount, Paid: "0", "Partly paid": "" }[choice]);
              }}
            />
            {choice}
          </label>
        ))}
      </div>
      {missing && (
        <p id={`${name}-error`} role="alert" className="text-sm text-red-700">
          Choose a payment status.
        </p>
      )}
      {status === "Partly paid" && (
        <div className="space-y-1">
          {children}
          <p className="text-sm text-muted">
            {monthly
              ? "Enter the total still due this month. We apply payments to the earliest dates first."
              : "If you’ve already paid $30 of an $80 bill, enter $50."}
          </p>
        </div>
      )}
    </fieldset>
  );
}
