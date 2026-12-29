/** Share the FiscalFreak identity across setup and the dashboard. */
export function Brand() {
  return (
    <div className="flex items-center gap-3">
      <img
        src="/assets/fiscalfreak.png"
        alt=""
        width="64"
        height="64"
        className="size-14 object-contain sm:size-16"
      />
      <div>
        <h1 className="text-3xl leading-none font-extrabold tracking-tighter">
          Fiscal<span className="text-brand">Freak</span>
        </h1>
        <p className="mt-1 text-xs font-medium text-muted sm:text-sm">
          Get weirdly into your finances.
        </p>
      </div>
    </div>
  );
}
