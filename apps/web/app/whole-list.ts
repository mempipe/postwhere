import { useCallback, useRef, useState } from "react";

import { useApi } from "./api-client";
import { loadAll } from "./publishing";

export interface WholeList<T> {
  /** Null until it first loads. */
  loaded: T[] | null;
  problem: string | null;
  /** Answers the list, or null when it could not be loaded. */
  refresh: () => Promise<T[] | null>;
  /** Shows a change API confirmed, then loads the list again. */
  change: (update: (items: T[]) => T[]) => void;
}

/**
 * One of the organization's lists, every page of it. It loads apart from the
 * publications, so neither hides the other when it fails. `field` holds the
 * items in API's answer.
 */
export function useWholeList<T>(path: string, field: string, name: string): WholeList<T> {
  const api = useApi();
  const [loaded, setLoaded] = useState<T[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const items = await loadAll<T>(async (cursor) => {
        const page = await api<{ [field: string]: unknown; next_cursor: string | null }>(
          `${path}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        );
        return { items: page[field] as T[], next_cursor: page.next_cursor };
      });
      if (request === latest.current) {
        setLoaded(items);
        setProblem(null);
      }
      return items;
    } catch (caught) {
      if (request === latest.current) {
        setProblem(
          `${name} could not be loaded: ${caught instanceof Error ? caught.message : String(caught)}`,
        );
      }
      return null;
    }
  }, [api, path, field, name]);

  const change = useCallback(
    (update: (items: T[]) => T[]) => {
      setLoaded((items) => items && update(items));
      // An answer still on its way may predate the change. This overtakes it.
      refresh();
    },
    [refresh],
  );

  return { loaded, problem, refresh, change };
}
