import { useState } from "react";

import { accountOf, type ChannelList } from "./channels";
import { describeDraft, type SavedDraft } from "./publishing";
import type { WholeList } from "./whole-list";

const SHOWN = 5;

export function DraftList({
  drafts: { loaded, problem },
  list,
  openId,
  unsaved,
  busy,
  onOpen,
}: {
  drafts: WholeList<SavedDraft>;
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
      <h3 id="drafts">Drafts</h3>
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
