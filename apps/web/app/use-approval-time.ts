import { useEffect, useReducer } from "react";
import { nextApprovalDeadline, type Publication } from "./publishing";

/** Wake the view at the first approval deadline without reloading its data. */
export function useApprovalTime(publications: Publication[]) {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const now = new Date();
  const next = nextApprovalDeadline(publications, now);
  useEffect(() => {
    if (next === undefined) return;
    // Browser timers overflow beyond a signed 32-bit delay.
    const timer = setTimeout(redraw, Math.min(next - Date.now(), 2_147_483_647));
    return () => clearTimeout(timer);
  });
  return now;
}
