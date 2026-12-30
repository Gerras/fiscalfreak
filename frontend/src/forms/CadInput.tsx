import { type ComponentProps, useState } from "react";
import { inputClass } from "../components/ui";
import { cadDraft, cadToCents } from "./drafts";

const maxDraftCharacters = 64;

/** Group dollars without rounding cents or discarding an unfinished decimal. */
function groupDollars(raw: string) {
  if (!/^\d*(?:\.\d{0,2})?$/.test(raw)) {
    return raw;
  }
  const [dollars, cents] = raw.split(".");
  const grouped = dollars.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return cents === undefined ? grouped : `${grouped}.${cents}`;
}

/** Keep formatting out of the draft, including the zero padding shown after editing. */
export function CadInput({
  value,
  change,
  onBlur,
  ...input
}: Pick<ComponentProps<"input">, "id" | "aria-invalid" | "aria-describedby" | "onBlur"> & {
  value: string;
  change: (raw: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const negative = value.startsWith("-");
  const amount = negative ? value.slice(1) : value;
  const cents = cadToCents(amount);
  const display = !editing && cents != null ? cadDraft(cents) : amount;
  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute top-2 left-3 text-sm text-muted">
        {negative ? "−$" : "$"}
      </span>
      <input
        {...input}
        className={`${inputClass} w-full pl-8 tabular-nums`}
        inputMode="decimal"
        value={groupDollars(display)}
        onFocus={(event) => {
          // Keep the full amount selected when removing display-only padding on focus.
          const el = event.currentTarget;
          if (display !== amount) {
            el.value = groupDollars(amount);
            el.select();
          }
          setEditing(true);
        }}
        onBlur={(event) => {
          setEditing(false);
          onBlur?.(event);
        }}
        onKeyDown={(event) => {
          if (event.key === ",") {
            event.preventDefault();
          }
        }}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text");
          if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)?(?:\.\d{1,2})?$/.test(text)) {
            event.preventDefault();
          }
        }}
        onChange={(event) => {
          const el = event.currentTarget;
          const raw = el.value.replaceAll(",", "");
          if (
            raw.length + Number(negative) > maxDraftCharacters ||
            !/^\d*(?:\.\d{0,2})?$/.test(raw)
          ) {
            return;
          }
          const before = el.value.slice(0, el.selectionStart ?? el.value.length);
          const formatted = groupDollars(raw);
          // Count editable characters so inserting a comma never moves the caret past a digit.
          const left = before.replaceAll(",", "").length;
          let cursor = 0;
          for (let count = 0; count < left; cursor++) {
            if (formatted[cursor] !== ",") {
              count++;
            }
          }
          el.value = formatted;
          el.setSelectionRange(cursor, cursor);
          change(negative && raw ? `-${raw}` : raw);
        }}
      />
    </div>
  );
}
