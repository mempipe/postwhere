"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useOrganizations } from "./organizations";
import { parse, startWriting, UnsentStore, type Unsent } from "./unsent";
import { useWork } from "./work";

export const unsentStore = new UnsentStore(() => localStorage);

interface Writing {
  unsent: Unsent;
  /** Changes the writing as it is now, which an earlier render may not show. */
  update: (change: (unsent: Unsent) => Unsent) => Unsent;
  /** False once the browser refused to keep it. */
  kept: boolean;
  /** Another window sent or cleared what this one showed. */
  endedElsewhere: boolean;
}

const Context = createContext<Writing | null>(null);

export function useWriting() {
  const value = useContext(Context);
  if (!value) throw new Error("useWriting must be used inside WritingProvider");
  return value;
}

/** The organization's unsent writing, the same in every window of this browser. */
export function WritingProvider({ children }: { children: ReactNode }) {
  const { userId } = useOrganizations();
  const { id } = useWork().organization;
  const [unsent, setUnsent] = useState(() => unsentStore.read(userId, id) ?? startWriting());
  const [kept, setKept] = useState(true);
  const [endedElsewhere, setEndedElsewhere] = useState(false);
  const latest = useRef(unsent);

  const update = useCallback(
    (change: (unsent: Unsent) => Unsent) => {
      const next = change(latest.current);
      latest.current = next;
      setKept(unsentStore.write(userId, id, next));
      setUnsent(next);
      setEndedElsewhere(false);
      return next;
    },
    [userId, id],
  );

  useEffect(() => {
    const key = unsentStore.key(userId, id);
    // Only other windows cause this event.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      const next = parse(event.key === null ? null : event.newValue);
      setEndedElsewhere(!next);
      latest.current = next ?? startWriting();
      setUnsent(latest.current);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [userId, id]);

  return <Context value={{ unsent, update, kept, endedElsewhere }}>{children}</Context>;
}
