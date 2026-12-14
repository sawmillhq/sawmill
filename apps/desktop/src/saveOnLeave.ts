// Saving the open page before the window goes away or loses focus, and so
// before a sync on refocus (App.tsx).
import { useEffect } from "react";

/** Calls `flush` when the window loses focus or is about to close. `flush` must stay the same function. */
export function useSaveOnLeave(flush: () => void) {
  useEffect(() => {
    window.addEventListener("blur", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("blur", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, [flush]);
}
