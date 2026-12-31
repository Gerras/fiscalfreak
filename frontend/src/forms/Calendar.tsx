import { Popover, PopoverButton, PopoverPanel } from "@headlessui/react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { localMonth } from "../utils";
import { requiredDate } from "./drafts";

/** Limit the calendar to an inclusive range of whole planning months. */
export interface CalendarOptions {
  monthOnly?: boolean;
  initialMonth?: string;
  bounds?: { first: string; last: string };
}

/** Pass selected ISO dates straight back to the form without parsing partial input. */
interface CalendarProps extends CalendarOptions {
  value: string;
  choose: (value: string) => void;
}

const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** Open on the saved date when possible, or the start of the active planning window. */
function CalendarGrid({ value, choose, monthOnly, bounds, initialMonth }: CalendarProps) {
  const min = bounds?.first ?? "0001-01";
  const max = bounds?.last ?? "9999-12";
  const [month, setMonth] = useState(() => {
    const saved = value.slice(0, 7);
    if (!requiredDate({ value: `${saved}-01` }) && saved >= min && saved <= max) {
      return saved;
    }
    return bounds?.first ?? initialMonth ?? localMonth();
  });
  const first = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(first);
  end.setUTCMonth(first.getUTCMonth() + 1, 0);
  const year = month.slice(0, 4);
  const title = monthOnly ? year : `${monthName.format(first)} ${year}`;
  const unit = monthOnly ? "year" : "month";
  const count = monthOnly ? 12 : end.getUTCDate();
  const columns = monthOnly ? 3 : 7;

  /** Navigate by full calendar pages without carrying a day into a shorter month. */
  function move(direction: number) {
    const next = new Date(first);
    next.setUTCMonth(first.getUTCMonth() + direction * (monthOnly ? 12 : 1));
    setMonth(next.toISOString().slice(0, 7));
  }

  return (
    <>
      <div className="mb-2 flex items-center justify-between font-semibold">
        <button
          type="button"
          aria-label={`Previous ${unit}`}
          disabled={month <= min || (monthOnly && year === "0001")}
          className="rounded-lg p-2 enabled:hover:bg-paper"
          onClick={() => move(-1)}
        >
          <ChevronLeft size={18} />
        </button>
        <span aria-live="polite">{title}</span>
        <button
          type="button"
          aria-label={`Next ${unit}`}
          disabled={month >= max || (monthOnly && year === "9999")}
          className="rounded-lg p-2 enabled:hover:bg-paper"
          onClick={() => move(1)}
        >
          <ChevronRight size={18} />
        </button>
      </div>
      <div className={monthOnly ? "grid grid-cols-3 gap-1" : "grid grid-cols-7 gap-0.5"}>
        {!monthOnly &&
          weekdays.map((day) => (
            <span className="py-1 text-center text-xs font-medium text-muted" key={day}>
              {day}
            </span>
          ))}
        {Array.from({ length: count }, (_, index) => {
          const num = String(index + 1).padStart(2, "0");
          const iso = monthOnly ? `${year}-${num}` : `${month}-${num}`;
          const name = monthOnly
            ? monthName.format(new Date(`${iso}-01`))
            : monthName.format(first);
          return (
            <button
              key={iso}
              type="button"
              style={!monthOnly && !index ? { gridColumnStart: first.getUTCDay() + 1 } : undefined}
              className="h-9 rounded-lg text-sm font-medium hover:bg-emerald-50 aria-pressed:bg-brand aria-pressed:text-white"
              aria-pressed={iso === value}
              aria-label={monthOnly ? `${name} ${year}` : `${name} ${index + 1}, ${year}`}
              onKeyDown={(event) => {
                const offset = {
                  ArrowDown: columns,
                  ArrowUp: -columns,
                  ArrowLeft: -1,
                  ArrowRight: 1,
                }[event.key];
                if (offset) {
                  event.preventDefault();
                  event.currentTarget.parentElement
                    ?.querySelectorAll("button")
                    [index + offset]?.focus();
                }
              }}
              onClick={() => choose(iso)}
            >
              {monthOnly ? name.slice(0, 3) : index + 1}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Keep the popup inside the viewport and restore focus to its trigger after selection. */
export function Calendar({ labelId, ...props }: CalendarProps & { labelId: string }) {
  return (
    <Popover className="absolute inset-y-0 right-0 flex items-center">
      <PopoverButton
        type="button"
        aria-label="Open calendar"
        aria-describedby={labelId}
        className="rounded-lg p-2.5 text-brand hover:bg-emerald-50 data-open:bg-emerald-50"
      >
        <CalendarDays aria-hidden size={18} />
      </PopoverButton>
      <PopoverPanel
        anchor={{ to: "bottom end", gap: 6, padding: 8 }}
        className="z-50 w-76 max-w-[calc(100vw-1rem)] overflow-auto rounded-2xl border border-line bg-white p-3 shadow-xl"
      >
        {({ close }) => (
          <CalendarGrid
            {...props}
            choose={(value) => {
              props.choose(value);
              close();
            }}
          />
        )}
      </PopoverPanel>
    </Popover>
  );
}
