import { useCallback, useRef, useState } from "react";

import { useApi } from "./api-client";
import { loadAll } from "./publishing";

export interface WholeList<T> {
  /** Null until there is something to show. */
  loaded: T[] | null;
  /** Until API first answers or fails. */
  loading: boolean;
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
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  // Numbers the requests and changes, so an older answer never replaces a newer
  // one. A slow answer still shows, even once a later request has started.
  const latest = useRef(0);
  const seen = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    let items: T[] | null = null;
    let failure: string | null = null;
    try {
      items = await loadAll<T>(async (cursor) => {
        const page = await api<{ [field: string]: unknown; next_cursor: string | null }>(
          `${path}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        );
        return { items: page[field] as T[], next_cursor: page.next_cursor };
      });
    } catch (caught) {
      failure = `${name} could not be loaded: ${caught instanceof Error ? caught.message : String(caught)}`;
    }
    if (request > seen.current) {
      seen.current = request;
      if (items) setLoaded(items);
      setProblem(failure);
      setLoading(false);
    }
    return items;
  }, [api, path, field, name]);

  const change = useCallback(
    (update: (items: T[]) => T[]) => {
      seen.current = ++latest.current;
      setLoaded((items) => update(items ?? []));
      refresh();
    },
    [refresh],
  );

  return { loaded, loading, problem, refresh, change };
}
