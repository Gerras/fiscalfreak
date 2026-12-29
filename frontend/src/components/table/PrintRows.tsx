import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** Load one page of matching rows for a server-side print request. */
export type ReadPage<T> = (
  page: number,
  signal: AbortSignal,
) => Promise<{ items: T[]; total_count: number }>;

/** Fetch all matching server pages only when the user requests a full printout. */
export function PrintRows<T>({
  rows,
  read,
  count,
  display,
}: {
  rows: T[];
  read: ReadPage<T>;
  count: number;
  display: (rows?: T[]) => void;
}) {
  const [status, setStatus] = useState<"ready" | "loading" | "error">("ready");
  const request = useRef<{ rows: T[]; controller: AbortController } | null>(null);
  useEffect(() => {
    if (request.current && request.current.rows !== rows) {
      request.current.controller.abort();
      request.current = null;
      setStatus("ready");
    }
  }, [rows]);
  useEffect(() => () => request.current?.controller.abort(), []);

  /** Abort a stale request and reject a mixed result set if the row count changes. */
  async function print() {
    const controller = new AbortController();
    request.current = { rows, controller };
    setStatus("loading");
    try {
      const all: T[] = [];
      for (let page = 1; all.length < count; page++) {
        const data = await read(page, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        if (data.total_count !== count || data.items.length === 0) {
          throw new Error("Results changed");
        }
        all.push(...data.items);
      }
      flushSync(() => display(all));
      window.print();
      setStatus("ready");
    } catch {
      if (!controller.signal.aborted) {
        setStatus("error");
      }
    } finally {
      display(undefined);
    }
  }

  const labels = { ready: "Print all rows", loading: "Preparing…", error: "Print failed · Retry" };
  return (
    <button
      type="button"
      className="rounded-lg px-2 py-1.5 text-sm font-medium text-brand hover:bg-paper"
      disabled={status === "loading"}
      onClick={() => {
        void print();
      }}
    >
      {labels[status]}
    </button>
  );
}

/** Expand client-side pages only while the browser prepares a printout. */
export function usePrintRows(enabled: boolean) {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const media = window.matchMedia("print");
    const change = () => setPrinting(media.matches);
    // Commit the full row model before the browser captures the print layout.
    const beforePrint = () => flushSync(() => setPrinting(true));
    const afterPrint = () => setPrinting(false);
    media.addEventListener("change", change);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    change();
    return () => {
      media.removeEventListener("change", change);
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, [enabled]);
  return enabled && printing;
}
