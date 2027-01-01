import { useContext, useState } from "react";

import { accountOf, type ChannelList } from "./channels";
import { describeDraft, type SavedDraft } from "./publishing";
import { Cover } from "./work-card";
import { profileFor } from "./artwork";
import { Icon, OrganizationArt } from "./ui";
import { TagNames } from "./tags";
import type { WholeList } from "./whole-list";

const SHOWN = 5;

export function DraftList({
  drafts: { loaded: all, problem },
  tag,
  name,
  list,
  openId,
  unsaved,
  busy,
  onOpen,
}: {
  drafts: WholeList<SavedDraft>;
  /** The tag the page is narrowed to. */
  tag: string;
  name: string;
  list: ChannelList;
  /** The draft in the composer, if any. */
  openId: string | undefined;
  /** The composer holds writing that opening a draft would replace. */
  unsaved: boolean;
  busy: boolean;
  onOpen: (draft: SavedDraft) => void;
}) {
  const files = useContext(OrganizationArt);
  const [every, setEvery] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const loaded = all?.filter(({ tags }) => !tag || tags.includes(tag));

  function open(draft: SavedDraft) {
    setAsking(null);
    onOpen(draft);
  }

  return (
    <section className="drafts" aria-labelledby="drafts">
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {loaded?.length ? (
        <ul className="tiles">
          {(every ? loaded : loaded.slice(0, SHOWN)).map((draft) => {
            const profile = profileFor(
              list.profiles,
              draft.channels.filter((c) => c.chosen).map((c) => c.channel_id),
            );
            return (
              <li key={draft.content_id} className="tile card publication">
                <Cover
                  name={profile?.name ?? name}
                  logo={profile && files[profile.id]}
                  body={draft.body}
                  contentId={draft.content_id}
                />
                <div className="tile-info">
                  <TagNames tags={draft.tags} />
                  <p className="body clamped">{draft.body}</p>
                  <p className="muted">
                    {describeDraft(
                      draft,
                      list.channels
                        .filter(({ id }) =>
                          draft.channels.some(
                            ({ channel_id, chosen }) => chosen && channel_id === id,
                          ),
                        )
                        .map(accountOf),
                    )}
                  </p>
                  {draft.content_id === openId ? (
                    <p className="muted">Current draft.</p>
                  ) : asking === draft.content_id && unsaved ? (
                    <div className="row">
                      <span>Your current text is not saved. Replace it with this draft?</span>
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
                        Edit draft <Icon name="right" />
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        loaded && (
          <p className="muted">
            {tag
              ? `No draft is tagged “${tag}”.`
              : "No drafts yet. Choose “Post here” to start writing."}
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
