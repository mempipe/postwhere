import { useState } from "react";

import { accountOf } from "./channels";
import { byDay, isReminder, type Entry } from "./entries";
import { EntryRow, Row } from "./entry-row";
import { Swap, swap, useHere } from "./here";
import { Notices } from "./notices";
import { useOrganizations } from "./organizations";
import { describeDraft, type SavedDraft } from "./publishing";
import { RecordPost } from "./records";
import { daysBefore } from "./schedules";
import { TagFilter } from "./tags";
import { Icon } from "./ui";
import { channelsOf, useWork } from "./work";

const LONG_DAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** A day as a person says it, with its date. */
export function dayName(at: string, now: Date) {
  const day = new Date(at);
  const near = [
    [0, "Today"],
    [-1, "Tomorrow"],
    [1, "Yesterday"],
  ].find(([before]) => daysBefore(now, before as number).toDateString() === day.toDateString());
  const date = day.getFullYear() === now.getFullYear() ? LONG_DAY : DATE;
  return near ? (
    <>
      {near[1]}{" "}
      <span className="muted">
        {new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(day)}
      </span>
    </>
  ) : (
    date.format(day)
  );
}

const PARTS = [
  ["", "All"],
  ["needs", "Needs you"],
  ["waiting", "Waiting"],
  ["drafts", "Drafts"],
  ["finished", "Finished"],
] as const;
type Show = (typeof PARTS)[number][0];

export function Schedule() {
  const work = useWork();
  const { organization, shown, shownDrafts, drafts, schedule, failed, records } = work;
  const { profile, tag, tags, from, searching, reloadAll } = work;
  const { showEarlier } = useOrganizations();
  const { search, at } = useHere();
  const [recording, setRecording] = useState(false);
  const show = PARTS.find(([part]) => part === search.get("show"))?.[0] ?? "";
  const counts: Partial<Record<Show, number>> = {
    needs: shown.needs.length,
    waiting: shown.waiting.length,
    drafts: shownDrafts.length,
  };
  const has = (part: Show) => show === "" || show === part;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " ");
  const loading = (!schedule && !failed) || records.loading || searching;
  const reminded = [...shown.needs, ...shown.waiting].some(({ items }) => items.some(isReminder));

  return (
    <section className="page">
      <header className="page-heading">
        <h1>Schedule</h1>
      </header>
      <nav className="tabs" aria-label="Parts of Schedule">
        {PARTS.map(([part, label]) => (
          <Swap
            key={part}
            href={at({ show: part || null })}
            aria-current={show === part ? "true" : undefined}
          >
            {label}
            {!!counts[part] && <span className="count">{counts[part]}</span>}
          </Swap>
        ))}
      </nav>
      <div className="tools">
        <span className="muted grow">Times in {zone}</span>
        <TagFilter
          known={tags.loaded ?? []}
          tag={tag}
          onChoose={(tag) => swap(at({ tag: tag || null }))}
        />
        <button className="link" onClick={() => setRecording(true)} disabled={recording}>
          Record a post
        </button>
        <button className="link" onClick={reloadAll}>
          Refresh
        </button>
      </div>
      {recording && <RecordPost close={() => setRecording(false)} />}
      <Notices />
      {loading && <p className="muted">Loading. This list is not complete yet.</p>}
      {profile && reminded && (
        <p className="muted">
          Posts to publish by hand belong to {organization.name} and appear in every profile.
        </p>
      )}
      {has("needs") && (
        <Part
          title="Needs you"
          entries={shown.needs}
          none={show && schedule && "Nothing needs you."}
        />
      )}
      {has("waiting") && (
        <Part
          title="Waiting"
          entries={shown.waiting}
          none={schedule && (shown.needs.length && !show ? "" : "Nothing is waiting to go out.")}
        />
      )}
      {has("drafts") && (shownDrafts.length > 0 || show) && (
        <section className="part">
          <h2>Drafts</h2>
          {shownDrafts.length ? (
            <ul className="entries">
              {shownDrafts.map((draft) => (
                <DraftRow key={draft.content_id} draft={draft} />
              ))}
            </ul>
          ) : (
            <p className="muted">
              {drafts.loading
                ? "Loading drafts…"
                : drafts.problem
                  ? ""
                  : profile
                    ? "No drafts for these channels. Choose All profiles for the others."
                    : "No drafts yet. Choose “Post here” to start writing."}
            </p>
          )}
        </section>
      )}
      {has("finished") && (
        <>
          <Part
            title="Finished"
            note={tag ? undefined : `Planned since ${DATE.format(from)}`}
            entries={shown.finished}
            none={schedule && "Nothing finished in this time."}
          />
          {!tag && schedule && (
            <button className="link earlier" onClick={() => showEarlier(daysBefore(from, 30))}>
              Show 30 days earlier
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Part({
  title,
  note,
  entries,
  none,
}: {
  title: string;
  note?: string;
  entries: Entry[];
  /** What to say when it is empty. Left out, an empty part is not shown. */
  none?: string | false | null;
}) {
  const { now } = useWork();
  if (!entries.length && !none) return null;
  return (
    <section className="part">
      <h2>
        {title} {note && <span className="muted">{note}</span>}
      </h2>
      {!entries.length && <p className="muted">{none}</p>}
      {byDay(entries).map(({ day, entries }) => (
        <section key={day} className="day">
          <h3>{dayName(entries[0].at, now)}</h3>
          <ul className="entries">
            {entries.map((entry) => (
              <EntryRow key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

function DraftRow({ draft }: { draft: SavedDraft }) {
  const { identity, schedule } = useWork();
  const { at } = useHere();
  const channels = channelsOf(draft);
  const names = (schedule?.list.channels ?? [])
    .filter(({ id }) => channels.includes(id))
    .map(accountOf);
  return (
    <Row
      id={draft.content_id}
      who={identity(channels)}
      body={draft.body}
      href={at({ draft: draft.content_id, item: null })}
      action={
        <>
          Continue <Icon name="right" />
        </>
      }
    >
      <span className="muted">{describeDraft(draft, names)}</span>
    </Row>
  );
}
