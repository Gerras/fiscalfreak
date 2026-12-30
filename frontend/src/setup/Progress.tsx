import { Check } from "lucide-react";
import type { OnboardingState } from "../api/generated";

const steps = [
  "Household",
  "Accounts",
  "Income",
  "Bills",
  "Recurring expenses",
  "Savings & reserve",
  "Review",
  "Finish",
];
const positions = {
  household: 1,
  accounts: 2,
  income: 3,
  bills: 4,
  services: 5,
  savings: 6,
  review: 7,
  finish: 8,
};

/** Match the decorative pose and progress indicator to the active page. */
export function Progress({ page }: { page: OnboardingState["page"] }) {
  const current = positions[page];
  return (
    <aside className="flex items-center gap-4 rounded-2xl border border-line bg-white p-4 shadow-xs md:block md:p-5">
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">Household setup</h2>
        <p className="mt-1 text-sm text-muted">
          Step {current} of {steps.length} · {steps[current - 1]}
        </p>
        <progress
          aria-label="Setup progress"
          value={current}
          max={steps.length}
          className="mt-2 block h-2 w-full overflow-hidden rounded-full accent-brand"
        />
        <ol className="mt-5 hidden space-y-1 md:block">
          {steps.map((step, index) => (
            <li
              key={step}
              aria-current={index + 1 === current ? "step" : undefined}
              className={`flex items-center gap-2 rounded-lg px-2 py-2 text-sm ${index + 1 === current ? "bg-emerald-50 font-semibold text-brand" : "text-muted"}`}
            >
              <span className="grid size-6 place-items-center rounded-full border border-line bg-white text-xs">
                {index + 1 < current ? <Check aria-label="Complete" size={15} /> : index + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </div>
      <img className="w-20 md:mx-auto md:mt-6 md:w-40" alt="" src={`/assets/setup-${page}.svg`} />
    </aside>
  );
}
