import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { lazy, type ReactNode, type RefObject, Suspense, useState } from "react";
import type { FinishedPlan } from "../api/generated";
import { getOnboardingOptions } from "../api/generated/@tanstack/react-query.gen";
import { Brand } from "../components/Brand";
import { Alert, Button } from "../components/ui";
import { Progress } from "./Progress";
import { Finished } from "./ReviewPage";

const Wizard = lazy(() => import("./Wizard"));

/** Offer setup without waiting for it to load before displaying the dashboard. */
export function SetupLink() {
  const { data } = useQuery(getOnboardingOptions());
  if (data?.state !== "pristine" && data?.state !== "draft") {
    return null;
  }
  return (
    <a className="text-sm" href="#setup">
      {data.state === "draft" ? "Resume setup" : "Set up my household"}
    </a>
  );
}

/** Open the latest saved page, or return existing households to their dashboard. */
export function Setup({
  guard,
  fallback,
}: {
  guard: RefObject<(() => void) | null>;
  fallback: ReactNode;
}) {
  const query = useQuery({
    ...getOnboardingOptions(),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [started, start] = useState(false);
  const [finished, setFinished] = useState<FinishedPlan>();
  if (finished) {
    return (
      <main className="mx-auto max-w-[1100px] space-y-5 px-3 py-5 sm:px-8">
        <Brand />
        <div className="grid items-start gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
          <Progress page="finish" />
          <section className="min-w-0 space-y-5 rounded-2xl border border-line bg-white p-4 shadow-xs sm:p-7">
            <h2 className="text-2xl font-bold tracking-tight">Your plan is saved</h2>
            <Finished plan={finished} />
          </section>
        </div>
      </main>
    );
  }
  const { data } = query;
  if (!query.isFetchedAfterMount || query.isPending) {
    return (
      <p role="status" className="p-6">
        Loading setup…
      </p>
    );
  }
  if (!data || query.isError) {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-6">
        <Alert>Could not load setup. Try again or return to the dashboard.</Alert>
        <Button onClick={() => void query.refetch()}>Try again</Button>
        <a className="ml-4" href="#overview">
          Dashboard
        </a>
      </div>
    );
  }
  if (data.state === "established" || data.state === "demo") {
    return fallback;
  }
  if (started || data.state === "draft") {
    return (
      <Suspense
        fallback={
          <p role="status" className="p-6">
            Loading setup…
          </p>
        }
      >
        <Wizard initial={data} guard={guard} onFinish={setFinished} />
      </Suspense>
    );
  }
  return (
    <main className="mx-auto max-w-[1100px] space-y-6 px-3 py-5 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Brand />
        <a className="text-sm" href="#overview">
          Dashboard
        </a>
      </header>
      <section className="mx-auto max-w-2xl rounded-2xl border border-line bg-white p-6 text-center shadow-xs sm:p-12">
        <img className="mx-auto w-44 sm:w-52" src="/assets/setup-welcome.svg" alt="" />
        <h2 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">
          Welcome to FiscalFreak
        </h2>
        <p className="mt-2 text-muted">Plan your month, then see how your spending adds up.</p>
        <Button primary className="mt-8 min-h-12 w-full max-w-md" onClick={() => start(true)}>
          Set up my household <ArrowRight size={18} aria-hidden />
        </Button>
        <p className="mt-8 text-sm text-muted">Your financial records stay on this computer.</p>
      </section>
    </main>
  );
}
