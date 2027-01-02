import { useEffect } from "react";

// An API key, a teammate or another organization can add work at any time.
const REFRESH_MS = 60_000;

/** Loads on opening, on return to the page, and every minute while it is in view. */
export function useAutoRefresh(load: () => void) {
  useEffect(() => {
    const loadInView = () => {
      if (document.visibilityState === "visible") load();
    };
    load();
    const timer = setInterval(loadInView, REFRESH_MS);
    // Hearing focus too would start a second refresh on the same return.
    document.addEventListener("visibilitychange", loadInView);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", loadInView);
    };
  }, [load]);
}
