import { useEffect, useRef } from "react";

import { isPublication, isRecord, summaryOf } from "./entries";
import { swap, useHere } from "./here";
import { formatTime } from "./publishing";
import { PublicationLeg } from "./publications";
import { RecordLeg } from "./records";
import { ReminderLeg } from "./reminders";
import { ContentTags } from "./tags";
import { Icon, Initials } from "./ui";
import { channelsOf, useWork } from "./work";

/** The open entry, beside the list it came from: every channel, and what can be done. */
export function Panel() {
  const { search, at } = useHere();
  const {
    open: entry,
    opening,
    now,
    identity,
    organization,
    tags,
    onTagged,
    said,
    say,
  } = useWork();
  const itemId = search.get("item");
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // Following a change keeps the person's place inside the panel.
    if (itemId && !panel.current?.contains(document.activeElement)) {
      heading.current?.focus({ preventScroll: true });
    }
  }, [itemId]);

  if (!itemId) return null;

  function close() {
    say(null);
    const row = document.getElementById(`entry-${entry?.id}`);
    swap(at({ item: null }), true);
    (row ?? document.getElementById("main-content"))?.focus({ preventScroll: true });
  }

  const who = entry && identity(channelsOf(entry));
  const beside = entry?.items.map(({ id }) => id) ?? [];
  return (
    <aside
      ref={panel}
      className="panel"
      aria-labelledby="panel-heading"
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
    >
      <header>
        <h2 id="panel-heading" ref={heading} tabIndex={-1}>
          {entry ? summaryOf(entry, now) : opening ? "Loading…" : "Not in Schedule"}
        </h2>
        <button className="icon" onClick={close} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>
      <p className="muted" role="status">
        {said}
      </p>
      {entry && who ? (
        <>
          <div className="identity">
            <Initials {...who} />
            <span>
              <strong>{who.name}</strong>
              <span className="muted">
                {isRecord(entry.items[0]) ? "Went live " : "Planned for "}
                {formatTime(entry.at)}
              </span>
            </span>
          </div>
          <p className="said-text" dir="auto">
            {entry.body}
          </p>
          <ul className="panel-legs">
            {entry.items.map((item) =>
              isPublication(item) ? (
                <PublicationLeg key={item.id} publication={item} beside={beside} />
              ) : isRecord(item) ? (
                <RecordLeg key={item.id} record={item} />
              ) : (
                <ReminderLeg key={item.id} reminder={item} beside={beside} />
              ),
            )}
          </ul>
          <ContentTags
            key={entry.content_id}
            organizationId={organization.id}
            item={entry}
            known={tags.loaded ?? []}
            onTagged={onTagged}
          />
        </>
      ) : (
        !opening && !said && <p className="muted">This post is no longer in this view.</p>
      )}
    </aside>
  );
}
