import { useEffect, useRef } from "react";

import { isPublication, isRecord, summaryOf, type Entry } from "./entries";
import { swapNow, Swap, useHere } from "./here";
import { useOrganizations } from "./organizations";
import { canStillGoOut, formatTime } from "./publishing";
import { PublicationLeg } from "./publications";
import { RecordLeg } from "./records";
import { ReminderLeg } from "./reminders";
import { ContentTags } from "./tags";
import { Icon, Initials } from "./ui";
import { channelsOf, useWork } from "./work";

// Worker starts within 5 seconds, and a person who just sent something is watching.
const WATCHING_MS = 3_000;
const WATCHING_FOR_MS = 120_000;

/** What is open, beside the list it came from: every channel, and what can be done. */
export function Panel() {
  const { search, at } = useHere();
  const { opened, opening, now, organization, tags, onTagged, said, say } = useWork();
  const { refresh } = useOrganizations();
  const itemId = search.get("item");
  const sent = search.get("sent");
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // Following a change keeps the person's place inside the panel.
    if (!panel.current?.contains(document.activeElement)) {
      heading.current?.focus({ preventScroll: true });
    }
  }, [itemId, sent]);

  const going = opened
    .flatMap(({ items }) => items.filter(isPublication))
    .some(
      (item) =>
        canStillGoOut(item) &&
        item.state !== "awaiting_approval" &&
        Math.abs(now.getTime() - Date.parse(item.planned_at)) < WATCHING_FOR_MS,
    );
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(refresh, WATCHING_MS);
    return () => clearInterval(timer);
  }, [going, refresh]);

  const [first] = opened;
  const row = useRef("");
  row.current = `entry-${first?.id}`;
  useEffect(
    () => () => {
      // On a phone the list can take the focus only once the panel no longer covers it.
      if (document.activeElement !== document.body) return;
      const back = document.getElementById(row.current) ?? document.getElementById("main-content");
      back?.focus({ preventScroll: true });
    },
    [],
  );

  function close() {
    say(null);
    swapNow({ item: null, sent: null });
  }

  const whole = first && { ...first, items: opened.flatMap(({ items }) => items) };
  return (
    <aside
      ref={panel}
      className="panel"
      aria-labelledby="panel-heading"
      onKeyDown={(event) => {
        // In a form it would lose what was typed.
        if (event.key === "Escape" && !(event.target as Element).closest("form")) close();
      }}
    >
      <header>
        <h2 id="panel-heading" ref={heading} tabIndex={-1} aria-live="polite">
          {whole ? summaryOf(whole, now) : opening ? "Loading…" : "Not in Schedule"}
        </h2>
        <button className="icon" onClick={close} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>
      <p className="muted" role="status">
        {said}
      </p>
      {opened.map((entry) => (
        <Opened key={entry.id} entry={entry} />
      ))}
      {first ? (
        <>
          <ContentTags
            key={first.content_id}
            organizationId={organization.id}
            item={first}
            known={tags.loaded ?? []}
            onTagged={onTagged}
          />
          {sent && (
            <p className="muted">
              You can close this. Anything that needs you stays on Today and in Schedule.
            </p>
          )}
          {sent && (
            <p>
              <Swap href={at({ compose: "" })}>Write another</Swap>
            </p>
          )}
        </>
      ) : (
        !opening && !said && <p className="muted">This post is no longer in this view.</p>
      )}
    </aside>
  );
}

function Opened({ entry }: { entry: Entry }) {
  const { identity } = useWork();
  const { at } = useHere();
  const who = identity(channelsOf(entry));
  const beside = entry.items.map(({ id }) => id);
  return (
    <section className="opened">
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
      <p className="reuse">
        <Swap href={at({ reuse: entry.id })}>Use this text again</Swap>
      </p>
    </section>
  );
}
