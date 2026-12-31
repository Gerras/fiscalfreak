import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode } from "react";
import type { DemoDashboard } from "../api/generated";
import { getDemoDashboardOptions } from "../api/generated/@tanstack/react-query.gen";
import { Alert, Button } from "../components/ui";

/** Keep preview controls separate from the household's saved browser preferences. */
export const DemoMode = createContext(false);

/** Show only bundled reports and always allow an exit, even on a failed request. */
export function Demo({
  exit,
  children,
}: {
  exit: () => void;
  children: (data: DemoDashboard) => ReactNode;
}) {
  const report = useQuery({ ...getDemoDashboardOptions(), retry: false, gcTime: 0 });
  return (
    <DemoMode.Provider value>
      <aside className="sticky top-0 z-40 flex items-center justify-between gap-3 bg-amber-100 px-4 py-2 text-amber-950 sm:px-8">
        <p className="text-sm">
          <strong>Demo mode</strong> · Fictional data
        </p>
        <Button className="shrink-0" onClick={exit}>
          Exit demo
        </Button>
      </aside>
      {report.isPending && (
        <p role="status" className="p-6">
          Loading demo…
        </p>
      )}
      {report.isError && (
        <div className="mx-auto max-w-xl space-y-4 p-6">
          <Alert>Could not load the demo.</Alert>
          <Button onClick={() => void report.refetch()}>Try again</Button>
        </div>
      )}
      {report.data && children(report.data)}
    </DemoMode.Provider>
  );
}
