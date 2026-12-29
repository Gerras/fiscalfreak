import { money } from "../utils";

export function RankedBarList({
  amounts,
  limit,
  selected,
  select,
}: {
  amounts: Record<string, number>;
  limit?: number;
  selected?: string;
  select?: (name: string) => void;
}) {
  const entries = Object.entries(amounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
  if (
    selected &&
    Object.hasOwn(amounts, selected) &&
    !entries.some(([name]) => name === selected)
  ) {
    entries.push([selected, amounts[selected]]);
  }
  const maximum = Math.max(1, ...entries.map(([, value]) => Math.abs(value)));
  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted">
        {select ? "No matching transactions." : "No spending this period."}
      </p>
    );
  }
  return (
    <div className="space-y-1">
      {entries.map(([name, amount]) => {
        const active = name === selected;
        const content = (
          <>
            <span className="wrap-anywhere">{name}</span>
            <span className="col-span-2 row-start-2 h-2 rounded-full bg-paper sm:col-span-1 sm:row-start-1 sm:col-start-2">
              <span
                className={`block h-full rounded-full ${amount < 0 ? "bg-blue-500" : "bg-brand"}`}
                style={{ width: `${(Math.abs(amount) / maximum) * 100}%` }}
              />
            </span>
            <strong className="text-right whitespace-nowrap">{money(amount)}</strong>
          </>
        );
        const layout =
          "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 text-left text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]";
        return select ? (
          <button
            key={name}
            type="button"
            aria-pressed={active}
            onClick={() => select(active ? "" : name)}
            className={`${layout} print-visible rounded-lg px-2 hover:bg-emerald-50 ${active ? "bg-emerald-50 text-brand ring-1 ring-brand" : ""}`}
          >
            {content}
          </button>
        ) : (
          <div key={name} className={layout}>
            {content}
          </div>
        );
      })}
    </div>
  );
}
