import { useCallback, useEffect, useState } from "react";
import { type Preference, resolveFilter, restoreFilter, saveFilters } from "./urlFilters";

/** Resolve the active tab's filters immediately and keep them in sync with browser history. */
export function useUrlFilters(active: boolean, key: Preference, choices: string[], fallback = "") {
  const [params, setParams] = useState<URLSearchParams>();
  useEffect(() => {
    if (!active) {
      setParams(undefined);
      return;
    }
    function restore() {
      if (window.location.hash !== (key === "month" ? "#spending" : "#budget")) {
        return;
      }
      restoreFilter(key, choices, fallback);
      setParams(new URL(window.location.href).searchParams);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [active, key, choices, fallback]);

  const change = useCallback((...args: Parameters<typeof saveFilters>) => {
    saveFilters(...args);
    setParams(new URL(window.location.href).searchParams);
  }, []);
  // Use the correct query key immediately, before the effect syncs history and storage.
  const initial =
    active && !params ? resolveFilter(key, choices, fallback).url.searchParams : undefined;
  return { params: params ?? initial, change };
}
