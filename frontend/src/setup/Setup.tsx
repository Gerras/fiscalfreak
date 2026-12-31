import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { lazy, type ReactNode, type RefObject, Suspense, useEffect, useRef, useState } from "react";
import type { FinishedPlan, OnboardingState } from "../api/generated";
import { getOnboardingOptions } from "../api/generated/@tanstack/react-query.gen";
import { Brand } from "../components/Brand";
import { Alert, Button } from "../components/ui";
import { Progress } from "./Progress";
import { RestoreBackup } from "./RestoreBackup";
import { Finished } from "./ReviewPage";

const Wizard = lazy(() => import("./Wizard"));

/** Resolve household status before mounting any dashboard queries or editors. */
export function HouseholdGate({
  dashboard,
  renderDemo,
}: {
  dashboard: ReactNode;
  renderDemo: (exit: () => void) => ReactNode;
}) {
  const query = useQuery({ ...getOnboardingOptions(), refetchOnMount: "always", retry: false });
  const [finished, setFinished] = useState<FinishedPlan>();
  const guard = useRef<(() => void) | null>(null);
  const { data } = query;
  const required = data?.state === "pristine" || (data?.state === "draft" && !!data.draft);

  useEffect(() => {
    if (!required && !finished) {
      return;
    }
    /** Keep the current wizard mounted across direct links and browser history changes. */
    function update() {
      if (window.location.hash === "#setup") {
        return;
      }
      if (required) {
        window.history.replaceState(null, "", "#setup");
        guard.current?.();
      } else {
        setFinished(undefined);
      }
    }
    update();
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, [required, finished]);

  if (finished) {
    return <Confirmation plan={finished} />;
  }
  if (!query.isFetchedAfterMount || query.isPending) {
    return (
      <p role="status" className="p-6">
        Loading household…
      </p>
    );
  }
  if (
    query.isError ||
    !data ||
    (!required && data.state !== "established" && data.state !== "demo")
  ) {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-6">
        <Alert>Could not load household status. Check the local database and try again.</Alert>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    );
  }
  return required ? (
    <Setup initial={data} guard={guard} onFinish={setFinished} renderDemo={renderDemo} />
  ) : (
    dashboard
  );
}

/** Confirm a committed plan before the user opens a dashboard section. */
function Confirmation({ plan }: { plan: FinishedPlan }) {
  return (
    <main className="mx-auto max-w-[1100px] space-y-5 px-3 py-5 sm:px-8">
      <Brand />
      <div className="grid items-start gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
        <Progress page="finish" />
        <section className="min-w-0 space-y-5 rounded-2xl border border-line bg-white p-4 shadow-xs sm:p-7">
          <h2 className="text-2xl font-bold tracking-tight">Your plan is saved</h2>
          <Finished plan={plan} />
        </section>
      </div>
    </main>
  );
}

/** Resume on arrival and pause at welcome after an explicit Save and exit. */
function Setup({
  initial,
  guard,
  onFinish,
  renderDemo,
}: {
  initial: OnboardingState;
  guard: RefObject<(() => void) | null>;
  onFinish: (plan: FinishedPlan) => void;
  renderDemo: (exit: () => void) => ReactNode;
}) {
  const [restoring, setRestoring] = useState(false);
  const [started, start] = useState(initial.state === "draft");
  const [demo, showDemo] = useState(false);
  if (demo) {
    return renderDemo(() => showDemo(false));
  }
  if (started) {
    return (
      <Suspense
        fallback={
          <p role="status" className="p-6">
            Loading setup…
          </p>
        }
      >
        <Wizard initial={initial} guard={guard} onFinish={onFinish} onExit={() => start(false)} />
      </Suspense>
    );
  }
  if (restoring) {
    return <RestoreBackup onBack={() => setRestoring(false)} />;
  }
  return (
    <main className="mx-auto max-w-[1100px] space-y-6 px-3 py-5 sm:px-8">
      <Brand />
      <section className="mx-auto max-w-2xl rounded-2xl border border-line bg-white p-6 text-center shadow-xs sm:p-12">
        <img className="mx-auto w-44 sm:w-52" src="/assets/setup-welcome.svg" alt="" />
        <h2 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">
          Welcome to FiscalFreak
        </h2>
        <p className="mt-2 text-muted">
          {initial.state === "draft"
            ? "Your draft is saved on this computer."
            : "Plan your month, then see how your spending adds up."}
        </p>
        <Button primary className="mt-8 min-h-12 w-full max-w-md" onClick={() => start(true)}>
          {initial.state === "draft" ? "Resume setup" : "Set up my household"}{" "}
          <ArrowRight size={18} aria-hidden />
        </Button>
        <Button className="mt-3 min-h-12 w-full max-w-md" onClick={() => showDemo(true)}>
          Explore demo
        </Button>
        <p className="mt-8 text-sm text-muted">Your financial records stay on this computer.</p>
        {initial.state === "pristine" && (
          <Button className="mt-4 w-full max-w-md" onClick={() => setRestoring(true)}>
            Restore backup
          </Button>
        )}
      </section>
    </main>
  );
}
