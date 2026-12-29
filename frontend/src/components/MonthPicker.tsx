import { ChevronLeft, ChevronRight } from "lucide-react";
import { localMonth, monthLabel } from "../utils";
import { Button, inputClass, Select } from "./ui";

type MonthPickerProps = {
  month: string;
  chooseMonth: (month: string) => void;
} & ({ months: string[] } | { firstMonth: string; disabled: boolean });

export function MonthPicker({ month, chooseMonth, ...options }: MonthPickerProps) {
  if ("firstMonth" in options) {
    return (
      <>
        <input
          type="month"
          id="plan-month"
          min={options.firstMonth}
          max="2099-12"
          aria-label="Plan month"
          value={month}
          className={inputClass}
          disabled={options.disabled}
          onChange={(event) => chooseMonth(event.target.value)}
        />
        <Button
          id="today-plan"
          disabled={options.disabled}
          onClick={() => chooseMonth(localMonth())}
        >
          This month
        </Button>
      </>
    );
  }
  const { months } = options;
  const index = months.indexOf(month);
  return (
    <div className="flex items-center gap-2">
      <Button
        aria-label="Previous month"
        disabled={index <= 0}
        onClick={() => chooseMonth(months[index - 1])}
      >
        <ChevronLeft size={20} aria-hidden />
      </Button>
      <Select
        aria-label="Spending month"
        value={month}
        onChange={(event) => chooseMonth(event.target.value)}
      >
        {months.map((key) => (
          <option key={key} value={key}>
            {monthLabel(key)}
          </option>
        ))}
      </Select>
      <Button
        aria-label="Next month"
        disabled={index === months.length - 1}
        onClick={() => chooseMonth(months[index + 1])}
      >
        <ChevronRight size={20} aria-hidden />
      </Button>
    </div>
  );
}
