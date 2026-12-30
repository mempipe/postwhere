import { useState } from "react";

import { accountOf, type ChannelList } from "./channels";
import { describeDraft, hasTag, type SavedDraft } from "./publishing";
import { TagNames } from "./tags";
import type { WholeList } from "./whole-list";

const SHOWN = 5;

export function DraftList({
  drafts: { loaded: all, problem },
  tag,
  list,
  openId,
  unsaved,
  busy,
  onOpen,
}: {
  drafts: WholeList<SavedDraft>;
  /** The tag the page is narrowed to. */
  tag: string;
  list: ChannelList;
  /** The draft in the composer, if any. */
  openId: string | undefined;
  /** The composer holds writing that opening a draft would replace. */
  unsaved: boolean;
  busy: boolean;
  onOpen: (draft: SavedDraft) => void;
}) {
  const [every, setEvery] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  // The one being written stays, so a save never seems to lose it.
  const loaded = all?.filter(
    ({ content_id, tags }) => !tag || content_id === openId || hasTag(tags, tag),
  );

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
          {(every ? loaded : loaded.slice(0, SHOWN)).map((draft) => (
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
              <TagNames tags={draft.tags} />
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
        loaded && (
          <p className="muted">
            {tag ? `No draft is tagged “${tag}”.` : "No drafts. Save one above to finish it later."}
          </p>
        )
      )}
      {loaded && loaded.length > SHOWN && (
        <button className="ghost older" onClick={() => setEvery(!every)}>
          {every ? "Show fewer drafts" : `Show all ${loaded.length} drafts`}
        </button>
      )}
    </section>
  );
}
