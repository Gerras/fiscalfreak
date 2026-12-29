import { type RefObject, useLayoutEffect, useState } from "react";

/** Protect unsaved edits when browser navigation bypasses Save and exit. */
export function useNavigationGuard(guard: RefObject<(() => void) | null>, dirty: boolean) {
  const [blocked, setBlocked] = useState(false);
  useLayoutEffect(() => {
    if (!dirty) {
      setBlocked(false);
      return;
    }
    /** Request the browser's confirmation before a full page unload. */
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    guard.current = () => setBlocked(true);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      guard.current = null;
    };
  }, [guard, dirty]);
  return blocked;
}
