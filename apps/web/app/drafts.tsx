import { useCallback, useEffect, useRef, useState } from "react";

import { useApi } from "./api-client";
import { accountOf, type ChannelList } from "./channels";
import { describeDraft, loadDrafts, type SavedDraft } from "./publishing";

const SHOWN = 5;

/**
 * The organization's drafts, loaded apart from its publications, so neither
 * hides the other when it fails. No timer loads them: API refuses an open draft
 * that changed, per 00017 D4.
 */
export function useDrafts(organizationId: string) {
  const api = useApi();
  const [loaded, setLoaded] = useState<SavedDraft[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const latest = useRef(0);

  /** Answers the drafts, or null when they could not be loaded. */
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const drafts = await loadDrafts((cursor) =>
        api(
          `/v1/orgs/${organizationId}/drafts${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        ),
      );
      if (request === latest.current) {
        setLoaded(drafts);
        setProblem(null);
      }
      return drafts;
    } catch (caught) {
      if (request === latest.current) {
        setProblem(
          `Drafts could not be loaded: ${caught instanceof Error ? caught.message : String(caught)}`,
        );
      }
      return null;
    }
  }, [api, organizationId]);

  useEffect(() => {
    refresh();
    const onReturn = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, [refresh]);

  return { loaded, problem, refresh };
}

export function DraftList({
  drafts: { loaded, problem, refresh },
  list,
  openId,
  unsaved,
  busy,
  onOpen,
}: {
  drafts: ReturnType<typeof useDrafts>;
  list: ChannelList;
  /** The draft in the composer, if any. */
  openId: string | undefined;
  /** The composer holds writing that opening a draft would replace. */
  unsaved: boolean;
  busy: boolean;
  onOpen: (draft: SavedDraft) => void;
}) {
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);

  function open(draft: SavedDraft) {
    setAsking(null);
    onOpen(draft);
  }

  return (
    <section className="drafts" aria-labelledby="drafts">
      <div className="row spread">
        <h3 id="drafts">Drafts</h3>
        <button className="ghost" onClick={refresh}>
          Refresh drafts
        </button>
      </div>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {loaded?.length ? (
        <ul className="list">
          {(all ? loaded : loaded.slice(0, SHOWN)).map((draft) => (
            <li key={draft.content_id} className="publication">
              <p className="body clamped">{draft.body}</p>
              <p className="muted">
                {describeDraft(
                  draft,
                  list.channels
                    .filter(({ id }) =>
                      draft.channels.some(({ channel_id, chosen }) => chosen && channel_id === id),
                    )
                    .map(accountOf),
                )}
              </p>
              {draft.content_id === openId ? (
                <p className="muted">Open in the form above.</p>
              ) : asking === draft.content_id && unsaved ? (
                <div className="row">
                  <span>What you are writing above is not saved. Replace it with this draft?</span>
                  <button className="ghost" onClick={() => open(draft)} disabled={busy}>
                    Yes, replace it
                  </button>
                  <button className="ghost" onClick={() => setAsking(null)} disabled={busy}>
                    Keep writing
                  </button>
                </div>
              ) : (
                <div className="row">
                  <button
                    className="ghost"
                    onClick={() => (unsaved ? setAsking(draft.content_id) : open(draft))}
                    disabled={busy}
                  >
                    Open
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        loaded && <p className="muted">No drafts. Save one above to finish it later.</p>
      )}
      {loaded && loaded.length > SHOWN && (
        <button className="ghost older" onClick={() => setAll(!all)}>
          {all ? "Show fewer drafts" : `Show all ${loaded.length} drafts`}
        </button>
      )}
    </section>
  );
}
