import Link from "next/link";

import { PROVIDER } from "./channels";
import {
  askOf,
  byDay,
  forToday,
  isPublication,
  isRecord,
  statusOf,
  type Ask,
  type Entry,
} from "./entries";
import { ASK_LABEL, EntryRow, usePlaceOf } from "./entry-row";
import { Swap, useHere } from "./here";
import { Notices } from "./notices";
import { useOrganizations } from "./organizations";
import { formatTime, type SavedDraft } from "./publishing";
import { manages } from "./roles";
import { dayName } from "./schedule";
import { Dateline, Icon } from "./ui";
import { channelsOf, useWork } from "./work";
import { WorkCard } from "./work-card";

const BADGE: Record<Ask, [label: string, tone: string]> = {
  approve: ["To review", "review"],
  publish: ["Due now", "unknown"],
  check: ["Outcome unknown", "uncertain"],
  retry: ["Failed", "failed"],
  expired: ["Expired", "failed"],
};

export function Today() {
  const {
    organization,
    all: work,
    shown,
    shownDrafts,
    profile,
    schedule,
    failed,
    now,
    drafts,
    reloadAll,
  } = useWork();
  const { at } = useHere();
  const { priorities, remaining, recent, upcoming } = forToday(shown, now);
  const complete = !!schedule && !failed;
  const blank =
    complete &&
    !drafts.loaded?.length &&
    !work.needs.length &&
    !work.waiting.length &&
    !work.finished.length;
  const kept = profile ? `?profile=${encodeURIComponent(profile.id)}` : "";
  const all = `/orgs/${organization.id}/schedule${kept}`;
  const more = (show: string) => `${all}${kept ? "&" : "?"}show=${show}`;
  const cards = shownDrafts.slice(0, 3 - priorities.length);
  return (
    <section className="page">
      <header className="page-heading">
        <div>
          <Dateline />
          <h1>Today</h1>
        </div>
      </header>
      <Notices />
      {!schedule && !failed && <p className="muted">Loading…</p>}
      {complete && recent.length > 0 && (
        <>
          <h2>Recently published</h2>
          <ul className="tiles priorities" aria-label="Recently published">
            {recent.map((entry) => (
              <EntryCard key={entry.id} entry={entry} href={at({ item: entry.id, sent: null })} />
            ))}
          </ul>
        </>
      )}
      {priorities.length + cards.length > 0 && (
        <>
          {complete && recent.length > 0 && <h2>Drafts</h2>}
          <ul
            className="tiles priorities"
            aria-label={priorities.length ? "Needs attention" : "Drafts"}
          >
            {priorities.map((entry) => (
              <EntryCard key={entry.id} entry={entry} href={at({ item: entry.id, sent: null })} />
            ))}
            {cards.map((draft) => (
              <DraftCard
                key={draft.content_id}
                draft={draft}
                href={at({ draft: draft.content_id })}
              />
            ))}
          </ul>
        </>
      )}
      {remaining > 0 && (
        <Link className="more-attention" href={more("needs")}>
          {remaining} more {remaining === 1 ? "post needs" : "posts need"} you in Schedule
        </Link>
      )}
      {blank ? (
        <Start connected={schedule.list.channels.length > 0} />
      ) : (
        <div className="heading next-heading">
          <h2>Up next</h2>
          <Link className="identity" href={all}>
            Full schedule <Icon name="right" />
          </Link>
        </div>
      )}
      {byDay(upcoming).map(({ day, entries }) => (
        <section key={day} className="day">
          <h3>{dayName(entries[0].at, now)}</h3>
          <ul className="entries">
            {entries.map((entry) => (
              <EntryRow key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
      {complete && !blank && !upcoming.length && (
        <p className="muted">
          Nothing scheduled yet.{" "}
          {!schedule.list.channels.length && (
            <Link href={`/orgs/${organization.id}?settings#channels`}>
              See how to connect an account in Settings.
            </Link>
          )}
        </p>
      )}
      <div className="desk-footer">
        {!!drafts.loaded?.length && <Link href={more("drafts")}>View drafts</Link>}
        <button className="link" onClick={reloadAll}>
          <Icon name="history" />
          Refresh
        </button>
      </div>
    </section>
  );
}

/** What to do first, where there is no work to show. */
function Start({ connected }: { connected: boolean }) {
  const { organization, details } = useWork();
  const { userId } = useOrganizations();
  const { at } = useHere();
  const me = details?.members.find((member) => member.userId === userId);
  const write = at({ compose: "" });
  if (connected) {
    return (
      <div className="start">
        <h2>Nothing is planned</h2>
        <p>Write once, choose where it goes, and publish it now or at a time you set.</p>
        <Swap className="primary" href={write}>
          Write a post
        </Swap>
      </div>
    );
  }
  const connects = !!me && manages(me.role);
  return (
    <div className="start">
      <h2>Connect an account to publish from</h2>
      <p>
        {me && !connects && "An owner or admin can connect one in Settings. "}
        Until then, you can write drafts, and plan posts that you publish by hand.
      </p>
      <div className="row">
        {connects && (
          <Link className="primary" href={`/orgs/${organization.id}?settings#channels`}>
            Connect an account
          </Link>
        )}
        <Swap className={connects ? "identity" : "primary"} href={write}>
          Write a draft
        </Swap>
      </div>
    </div>
  );
}

function EntryCard({ entry, href }: { entry: Entry; href: string }) {
  const { identity, organization, schedule, now } = useWork();
  const placeOf = usePlaceOf();
  const asked = askOf(entry, now);
  const networks = [...new Set(entry.items.flatMap((item) => placeOf(item).network ?? []))];
  const published = entry.items.filter((item) => isPublication(item) && item.state === "published");
  const [badge, tone] = asked ? BADGE[asked.ask] : ["Published", "published"];

  function description() {
    if (!asked) {
      const where = published.map((item) => placeOf(item)).map(name);
      return `${new Intl.ListFormat("en").format(where)}\nPlanned for ${formatTime(entry.at)}`;
    }
    const { ask, item } = asked;
    const place = name(placeOf(item));
    const channel =
      isPublication(item) && schedule?.list.channels.find(({ id }) => id === item.channel_id);
    if (ask === "approve" && channel && channel.status !== "active") {
      return `Reconnect ${place} in Settings before publishing.`;
    }
    const says = {
      approve: `Review the text and time for ${place}.`,
      publish: `Publish on ${placeOf(item).network} as ${placeOf(item).account}, then record the link.`,
      check: `Check ${place} and record what happened.`,
      retry: `See why this didn’t reach ${place} before retrying.`,
      expired: "Change its time to allow approval, or cancel it.",
    }[ask];
    // The other channels' results stay in sight beside what one of them asks.
    const others = entry.items.filter((other) => other !== item && !isRecord(other));
    const rest = others.map(
      (other) => `${placeOf(other).network}: ${statusOf(other, now).label.toLowerCase()}`,
    );
    return [says, rest.join(" · ")].filter(Boolean).join("\n");
  }

  return (
    <WorkCard
      id={`entry-${entry.id}`}
      contentId={entry.content_id}
      {...identity(channelsOf(entry))}
      art={organization.artwork?.[entry.content_id]}
      body={entry.body}
      description={description()}
      networks={networks}
      badge={badge}
      tone={tone}
      action={asked ? ASK_LABEL[asked.ask] : "View details"}
      href={href}
    />
  );
}

function name({ network, account }: { network?: string; account: string }) {
  return [account, network].filter(Boolean).join(" on ");
}

function DraftCard({ draft, href }: { draft: SavedDraft; href: string }) {
  const { identity, organization, schedule } = useWork();
  const channels = channelsOf(draft);
  const networks = [
    ...(schedule?.list.channels ?? [])
      .filter(({ id }) => channels.includes(id))
      .map(({ provider }) => PROVIDER[provider]),
    ...draft.reminders.map(({ network }) => network),
  ];
  return (
    <WorkCard
      contentId={draft.content_id}
      {...identity(channels)}
      art={organization.artwork?.[draft.content_id]}
      body={draft.body}
      description={
        draft.body.split("\n").slice(1).join(" ").trim() ||
        "Continue writing and choose where and when to publish."
      }
      networks={[...new Set(networks.filter(Boolean))]}
      badge="Draft"
      tone="review"
      action="Continue writing"
      href={href}
    />
  );
}
