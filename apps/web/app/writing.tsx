import { useSyncExternalStore } from "react";

import { useOrganizations } from "./organizations";
import { UnsentStore, type Unsent } from "./unsent";
import { useWork } from "./work";

export const unsentStore = new UnsentStore(() => localStorage);

function subscribe(listener: () => void) {
  const stop = unsentStore.subscribe(listener);
  // Only other windows cause this event.
  window.addEventListener("storage", listener);
  return () => {
    stop();
    window.removeEventListener("storage", listener);
  };
}

/** The organization's unsent writing, the same on every page and in every window. */
export function useWriting() {
  const { userId } = useOrganizations();
  const { id } = useWork().organization;
  const now = useSyncExternalStore(subscribe, () => unsentStore.read(userId, id));
  return {
    ...now,
    /** Changes the writing shown, unless it was sent or replaced since. */
    update: (change: (unsent: Unsent) => Unsent) =>
      unsentStore.update(userId, id, now.unsent.key, change),
  };
}
