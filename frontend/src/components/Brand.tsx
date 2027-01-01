/** Allow the dashboard to share its top row with an action on narrow phones. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${compact ? "min-w-0 flex-1 max-[420px]:gap-2" : ""}`}>
      <img
        src="/assets/fiscalfreak.png"
        alt=""
        width="64"
        height="64"
        className={`size-14 shrink-0 object-contain sm:size-16 ${compact ? "max-[420px]:size-10" : ""}`}
      />
      <div>
        <h1
          className={`text-3xl leading-none font-extrabold tracking-tighter ${compact ? "max-[420px]:text-xl" : ""}`}
        >
          Fiscal<span className="text-brand">Freak</span>
        </h1>
        <p className="mt-1 text-xs font-medium text-muted sm:text-sm">
          Get weirdly into your finances.
        </p>
      </div>
    </div>
  );
}
