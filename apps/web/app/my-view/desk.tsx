"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { artwork, displayProfiles, profileFor } from "../artwork";
import { answer, type Answer } from "../api";
import { useApi } from "../api-client";
import { useAuth } from "../auth-client";
import { PublicationItem, useAutoRefresh } from "../publications";
import {
  canStillGoOut,
  describeState,
  formatTime,
  loadAll,
  type SavedDraft,
  schedulerWarning,
  type Publication,
  type Reminder,
  type Scheduler,
} from "../publishing";
import { ReminderItem } from "../reminders";
import { ScheduleRow } from "../schedule-row";
import { WorkCard } from "../work-card";
import { PROVIDER } from "../channels";
import { Dateline, Initials, Icon, ErrorText } from "../ui";
import { useApprovalTime } from "../use-approval-time";
import {
  answered,
  byProgress,
  deskItems,
  dateGroups,
  changed,
  daysBefore,
  listed,
  loadSchedule,
  narrowed,
  remindersChanged,
  type Part,
} from "./schedules";

const DAY = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });

function identity(part: Part, channels: string[]) {
  const profile = profileFor(part.schedule?.list.profiles ?? [], channels);
  return profile
    ? { name: profile.name, logo: part.organization.artwork?.[profile.id] }
    : { name: part.organization.name };
}

export function Desk({ today = false }: { today?: boolean }) {
  const search = useSearchParams();
  const [drafts, setDrafts] = useState<Record<string, { items: SavedDraft[]; failed: boolean }>>(
    {},
  );
  const draftRequest = useRef(0);
  const chooser = useRef<HTMLDialogElement>(null);
  const api = useApi();
  const { client } = useAuth();
  // Null until Auth first lists the organizations.
  const [parts, setParts] = useState<Part[] | null>(null);
  const [scheduler, setScheduler] = useState<Answer<Scheduler> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const organizationId = search.get("org") ?? search.get("filter") ?? "";
  const profileId = search.get("profile") ?? "";
  function filterQuery(id: string, profile?: string) {
    const query = new URLSearchParams();
    if (id) query.set(scoped ? "org" : "filter", id);
    if (profile) query.set("profile", profile);
    return query.size ? "?" + query : "";
  }
  function filter(id: string, profile?: string) {
    window.history.replaceState(null, "", window.location.pathname + filterQuery(id, profile));
  }
  // What became of a reminder, once its card is gone.
  const [said, setSaid] = useState<string | null>(null);
  // Where the finished publications start.
  const start = useRef(daysBefore(new Date(), 7));
  const waited = useRef(new Map<string, string>());
  // Numbers the refreshes and changes, so an older answer never replaces a newer one.
  const latest = useRef(0);
  const seen = useRef(0);

  const refresh = useCallback(
    async (includeDrafts = false) => {
      const request = ++latest.current;
      const from = today ? daysBefore(new Date(), 7) : start.current;
      const organizations = (await client.organization.list().catch(() => null))?.data;
      if (request < seen.current) return;
      seen.current = request;
      if (!organizations) {
        setProblem(
          "Your organizations could not be loaded, so this may be missing work or out of date.",
        );
        return;
      }
      setProblem(null);
      setParts((parts) =>
        listed(
          parts ?? [],
          organizations.map(({ id, name, metadata }) => ({ id, name, artwork: artwork(metadata) })),
        ),
      );
      // Drafts refresh on entry and return. A draft failure cannot hide the schedule.
      if (includeDrafts) {
        draftRequest.current = request;
        for (const { id } of organizations) {
          let incomplete = false;
          loadAll<SavedDraft>(async (cursor) => {
            const page = await api<{ drafts: SavedDraft[]; next_cursor: string | null }>(
              `/v1/orgs/${id}/drafts${cursor ? "?cursor=" + encodeURIComponent(cursor) : ""}`,
            ).catch(() => {
              incomplete = true;
              return { drafts: [], next_cursor: null };
            });
            if (today && !cursor && page.next_cursor && request === draftRequest.current) {
              // Only preview the first page on entry. A refresh may already show a match from a later page.
              setDrafts((old) =>
                old[id] ? old : { ...old, [id]: { items: page.drafts, failed: false } },
              );
            }
            return { items: page.drafts, next_cursor: page.next_cursor };
          }).then((items) => {
            if (request !== draftRequest.current) return;
            setDrafts((old) => ({
              ...old,
              [id]: {
                items: incomplete && !items.length ? (old[id]?.items ?? []) : items,
                failed: incomplete,
              },
            }));
          });
        }
      }
      for (const { id } of organizations) {
        answer(() => loadSchedule(api, id, from, today ? undefined : waited.current)).then((sent) =>
          setParts((parts) => parts && answered(parts, id, request, sent)),
        );
      }
      // One status for the whole installation, so any organization can ask for it.
      if (organizations.length) {
        const sent = await answer(() =>
          api<Scheduler>(`/v1/orgs/${organizations[0].id}/scheduler`),
        );
        if (request >= seen.current) setScheduler(sent);
      }
    },
    [api, client, today],
  );

  const { chosen, profile, shown, publications, reminders } = narrowed(
    parts ?? [],
    organizationId,
    profileId,
  );
  const { unfinished, finished } = byProgress(publications, reminders);
  const names = (parts: Part[]) => parts.map(({ organization }) => organization.name).join(", ");
  const failed = shown.filter((part) => part.failed);
  const loading = shown.filter((part) => !part.schedule && !part.failed);
  const complete = !failed.length && !loading.length;
  const from = shown
    .flatMap(({ schedule }) => schedule?.from ?? [])
    .reduce<Date | null>((latest, from) => (latest && latest > from ? latest : from), null);
  const warning =
    !!parts?.length &&
    scheduler &&
    (scheduler.kind === "answered"
      ? schedulerWarning(scheduler.value)
      : "Postwhere could not check its scheduler, so it cannot say whether scheduled publications are going out.");

  const load = useCallback(() => refresh(true), [refresh]);
  useAutoRefresh(
    load,
    refresh,
    parts?.some(
      ({ schedule }) => schedule?.publications.some(canStillGoOut) || !!schedule?.reminders.length,
    ) ?? false,
  );

  function item(entry: Publication | Reminder) {
    const part = shown.find(({ organization }) => organization.id === entry.organization_id);
    if ("network" in entry) {
      return (
        <ReminderItem
          key={entry.id}
          organizationId={entry.organization_id}
          organizationName={part?.organization.name}
          reminder={entry}
          change={(update) => {
            const request = ++latest.current;
            setParts(
              (parts) => parts && remindersChanged(parts, entry.organization_id, update, request),
            );
            refresh();
          }}
          say={setSaid}
        />
      );
    }
    const publication = entry;
    return (
      <PublicationItem
        key={publication.id}
        organizationId={publication.organization_id}
        organizationName={part?.organization.name}
        identity={part && identity(part, [publication.channel_id])}
        art={part?.organization.artwork?.[publication.content_id]}
        publication={publication}
        now={now}
        channel={part?.schedule?.list.channels.find(({ id }) => id === publication.channel_id)}
        onChanged={(result) => {
          if (result) {
            const request = ++latest.current;
            setParts((parts) => parts && changed(parts, result, request));
          }
          refresh();
        }}
      />
    );
  }

  const now = useApprovalTime(publications);
  const { priorities, remaining, recent, upcoming } = deskItems(unfinished, finished, now);
  const org = chosen?.organization;
  const scoped = chosen && search.get("org") === chosen.organization.id;
  const scope = filterQuery(org?.id === organizationId ? organizationId : "", profile?.id);
  const schedule = "/my-view" + scope;
  const saved = shown.flatMap((part) =>
    (drafts[part.organization.id]?.items ?? [])
      .filter(
        (draft) =>
          !profile ||
          draft.channels.some((c) => c.chosen && profile.channel_ids.includes(c.channel_id)),
      )
      .map((draft) => ({
        draft,
        part,
        author: identity(
          part,
          draft.channels.filter((c) => c.chosen).map((c) => c.channel_id),
        ),
      })),
  );
  const choices = scoped ? [chosen] : (parts ?? []);
  const profileNames = new Map<string, number>();
  for (const part of choices) {
    for (const { name } of part.schedule?.list.profiles ?? []) {
      profileNames.set(name, (profileNames.get(name) ?? 0) + 1);
    }
  }
  const draftErrors = shown.filter((part) => drafts[part.organization.id]?.failed);
  const jumpToDrafts = useRef(search.has("drafts"));
  const draftsLoading = shown.some(({ organization }) => drafts[organization.id] === undefined);
  useEffect(() => {
    if (!today && jumpToDrafts.current && parts?.length && !draftsLoading && !loading.length) {
      jumpToDrafts.current = false;
      document.getElementById("drafts")?.focus();
    }
  }, [parts, draftsLoading, loading.length, today]);

  const compose = (id: string) =>
    "/orgs/" + id + "?compose" + (profile ? "&profile=" + encodeURIComponent(profile.id) : "");
  const post = (
    <>
      <Icon name="plus" />
      Post here
    </>
  );
  const itemLink = (id: string) =>
    schedule + (scope ? "&" : "?") + "item=" + encodeURIComponent(id);
  function upcomingLink(entry: Publication | Reminder) {
    const part = shown.find((p) => p.organization.id === entry.organization_id)!;
    const channel =
      "channel_id" in entry && part.schedule?.list.channels.find((c) => c.id === entry.channel_id);
    const view =
      "network" in entry
        ? { label: "Publish by hand", tone: "reported" }
        : describeState(entry, now);
    return (
      <ScheduleRow
        key={entry.id}
        href={itemLink(entry.id)}
        at={entry.planned_at}
        body={entry.body}
        organizationName={part.organization.name}
        identity={identity(part, "channel_id" in entry ? [entry.channel_id] : [])}
        network={
          "network" in entry ? entry.network : channel ? PROVIDER[channel.provider] : undefined
        }
        status={view.label}
        tone={view.tone}
      />
    );
  }
  function postCard(entry: Publication | Reminder) {
    const part = shown.find((p) => p.organization.id === entry.organization_id)!;
    const channel =
      "channel_id" in entry && part.schedule?.list.channels.find((c) => c.id === entry.channel_id);
    const network = "network" in entry ? entry.network : channel ? PROVIDER[channel.provider] : "";
    const account = "network" in entry ? entry.account : channel ? channel.handle : null;
    const destination = [account, network].filter(Boolean).join(" on ") || "this account";
    const approval = entry.state === "awaiting_approval" && describeState(entry, now);
    const [badge, tone, action, description] =
      approval && !approval.approvable
        ? [
            approval.label,
            approval.tone,
            "View post",
            "Change its time to allow approval, or cancel it.",
          ]
        : entry.state === "published"
          ? [
              "Published",
              "published",
              "View details",
              destination + "\nPlanned for " + formatTime(entry.planned_at),
            ]
          : approval
            ? [
                "To review",
                "review",
                "Review post",
                "Review the text and time for " + destination + ".",
              ]
            : entry.state === "waiting"
              ? [
                  "Due now",
                  "unknown",
                  "View reminder",
                  "Publish on " + network + " as " + account + ", then record the link.",
                ]
              : entry.state === "outcome_unknown"
                ? [
                    "Outcome unknown",
                    "uncertain",
                    "Check outcome",
                    "Check " + destination + " and record what happened.",
                  ]
                : [
                    "Failed",
                    "failed",
                    "Review failure",
                    "See why this didn’t reach " + destination + " before retrying.",
                  ];
    return (
      <WorkCard
        key={entry.id}
        contentId={entry.content_id}
        {...identity(part, "channel_id" in entry ? [entry.channel_id] : [])}
        art={part.organization.artwork?.[entry.content_id]}
        body={entry.body}
        description={
          channel && channel.status !== "active" && approval && approval.approvable
            ? "Reconnect " + destination + " in organization settings before publishing."
            : description
        }
        networks={network ? [network] : []}
        badge={badge}
        tone={tone}
        action={action}
        href={itemLink(entry.id)}
      />
    );
  }
  const cards = [
    ...priorities.map(postCard),
    ...saved.slice(0, 3 - priorities.length).map(({ draft, part, author }) => {
      const networks =
        part.schedule?.list.channels
          .filter((c) => draft.channels.some((d) => d.chosen && d.channel_id === c.id))
          .map((c) => PROVIDER[c.provider]) ?? [];
      return (
        <WorkCard
          key={draft.content_id}
          contentId={draft.content_id}
          {...author}
          art={part.organization.artwork?.[draft.content_id]}
          body={draft.body}
          description={
            draft.body.split("\n").slice(1).join(" ").trim() ||
            "Continue writing and choose where and when to publish."
          }
          networks={[...new Set([...networks, ...draft.reminders.map((r) => r.network)])]}
          badge="Draft"
          tone="review"
          action="Continue writing"
          href={"/orgs/" + part.organization.id + "?draft=" + draft.content_id}
        />
      );
    }),
  ];
  function groups(entries: (Publication | Reminder)[], section: string) {
    return dateGroups(entries).flatMap(({ day, items }) => [
      <li key={section + day} className="part">
        <h2>
          {new Date(items[0].planned_at).toLocaleDateString("en-GB", {
            weekday: "short",
            day: "numeric",
            month: "short",
            ...(new Date(items[0].planned_at).getFullYear() !== new Date().getFullYear()
              ? { year: "numeric" }
              : {}),
          })}
        </h2>
        <span className="muted">
          {items.length} {items.length === 1 ? "post" : "posts"}
        </span>
      </li>,
      ...items.map(item),
    ]);
  }

  return (
    <section className="schedule">
      <header className="page-heading">
        <div>
          <Dateline />
          <h1>{today ? "Today" : "Schedule"}</h1>
        </div>
        {org ? (
          <Link className="primary" href={compose(org.id)}>
            {post}
          </Link>
        ) : parts?.length ? (
          <button className="primary" onClick={() => chooser.current?.showModal()}>
            {post}
          </button>
        ) : null}
      </header>
      <dialog className="card" ref={chooser} aria-labelledby="choose-org">
        <h2 id="choose-org">Where are you posting?</h2>
        <div className="stack">
          {parts?.map(({ organization }) => (
            <Link className="option identity" key={organization.id} href={compose(organization.id)}>
              <Initials name={organization.name} />
              {organization.name}
              <Icon name="right" />
            </Link>
          ))}
          <button className="ghost" onClick={() => chooser.current?.close()}>
            Cancel
          </button>
        </div>
      </dialog>
      {warning && (
        <div className="notice" role="alert">
          <p>{warning}</p>
        </div>
      )}
      {failed.length > 0 && (
        <div className="notice" role="alert">
          <p>This view is incomplete. The schedule may be out of date for {names(failed)}.</p>
        </div>
      )}
      {draftErrors.length > 0 && (
        <p className="error" role="alert">
          Some drafts could not be loaded for {names(draftErrors)}. The list may be incomplete or
          out of date.
        </p>
      )}
      <ErrorText error={problem} />
      {!parts ? (
        !problem && <p className="muted">Loading…</p>
      ) : !parts.length ? (
        <p>
          You have no organizations yet. <Link href="/?settings">Create one</Link> to start
          publishing.
        </p>
      ) : (
        <>
          {scoped && parts.length > 1 && (
            <p className="muted">
              {chosen.organization.name} ·{" "}
              <Link href={today ? "/" : "/my-view"}>All organizations</Link>
            </p>
          )}
          <div className="filters" role="group" aria-label="Publishing profile">
            <button
              aria-pressed={!profile && (!chosen || choices.length === 1)}
              onClick={() => filter(scoped ? chosen.organization.id : "")}
            >
              All profiles
            </button>
            {choices.map(({ organization: { id, name, artwork }, schedule }) => [
              choices.length > 1 && (
                <button
                  key={id}
                  aria-pressed={org?.id === id && !profile}
                  onClick={() => filter(id)}
                >
                  <Initials name={name} />
                  {name}
                </button>
              ),
              ...displayProfiles(schedule?.list.profiles ?? [], artwork).map((p) => (
                <button
                  key={p.id}
                  aria-pressed={profile?.id === p.id}
                  title={name}
                  onClick={() => filter(id, p.id)}
                >
                  <Initials name={p.name} logo={artwork?.[p.id]} />
                  {(profileNames.get(p.name) ?? 0) > 1 ? name + " · " + p.name : p.name}
                </button>
              )),
            ])}
          </div>
          {profile && reminders.length > 0 && (
            <p className="muted">
              Reminders to publish by hand belong to {org?.name} and appear in every profile.
            </p>
          )}
          <p className="muted said" role="status">
            {said}
          </p>
          {loading.length > 0 && <p className="muted">Loading {names(loading)}…</p>}
          {today ? (
            <>
              {complete && recent.length > 0 && (
                <>
                  <h2 className="recent-heading">Recently published</h2>
                  <ul className="tiles priorities" aria-label="Recently published">
                    {recent.map(postCard)}
                  </ul>
                </>
              )}
              {!!cards.length && (
                <>
                  {complete && !!recent.length && <h2>Drafts</h2>}
                  <ul
                    className="tiles priorities"
                    aria-label={priorities.length ? "Needs attention" : "Drafts"}
                  >
                    {cards}
                  </ul>
                </>
              )}
              {remaining > 0 && (
                <Link className="more-attention" href={schedule}>
                  {remaining} more {remaining === 1 ? "item needs" : "items need"} attention in
                  Schedule
                </Link>
              )}
              <div className="heading next-heading">
                <h2>Up next</h2>
                <Link className="identity" href={schedule}>
                  Full schedule <Icon name="right" />
                </Link>
              </div>
              {!!upcoming.length ? (
                <ul className="timeline">{upcoming.map(upcomingLink)}</ul>
              ) : (
                complete && (
                  <p className="muted">
                    Nothing scheduled yet.{" "}
                    {chosen?.schedule?.list.channels.length === 0 && (
                      <Link href={`/orgs/${chosen.organization.id}?settings#channels`}>
                        See how to connect an account in organization settings.
                      </Link>
                    )}
                  </p>
                )
              )}
            </>
          ) : (
            <>
              {search.has("item") &&
                complete &&
                ![...unfinished, ...finished].some((entry) => entry.id === search.get("item")) && (
                  <p className="muted">This item is no longer in this view.</p>
                )}
              <ul className="timeline">
                {[
                  ...groups(unfinished, "waiting"),
                  complete && !unfinished.length && (
                    <li key="empty" className="muted">
                      Nothing is waiting.
                    </li>
                  ),
                  <li key="finished" className="part history">
                    <h2>Finished</h2>
                    {from && <span className="muted">Planned since {DAY.format(from)}</span>}
                  </li>,
                  ...groups(finished, "finished"),
                ]}
              </ul>
              <button
                className="link"
                onClick={() => {
                  start.current = daysBefore(start.current, 30);
                  refresh();
                }}
              >
                Show 30 days earlier
              </button>
              <div className="heading section-heading">
                <h2 id="drafts" tabIndex={-1}>
                  Drafts
                </h2>
                <span className="muted">{saved.length}</span>
              </div>
              {draftsLoading ? (
                <p className="muted">Loading drafts…</p>
              ) : saved.length ? (
                <ul className="timeline">
                  {saved.map(({ part, draft, author }) => (
                    <li key={draft.content_id} className="publication">
                      <Link
                        className="draft-row"
                        href={"/orgs/" + part.organization.id + "?draft=" + draft.content_id}
                      >
                        <Initials {...author} />
                        <span className="entry-copy">
                          <strong>{draft.body}</strong>
                          <span className="muted">{author.name}</span>
                        </span>
                        <span className="state">Draft</span>
                        <Icon name="next" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                !draftErrors.length && (
                  <p className="muted">
                    {profile
                      ? "No drafts for these channels. Choose All profiles for unassigned drafts."
                      : "No drafts to show."}
                  </p>
                )
              )}
              <div className="heading section-heading">
                <h2>Publications and records</h2>
              </div>
              <div className="tools">
                {shown.map(({ organization }) => (
                  <Link key={organization.id} href={"/orgs/" + organization.id}>
                    {organization.name} <Icon name="right" />
                  </Link>
                ))}
              </div>
            </>
          )}
        </>
      )}
      <div className="desk-footer">
        {today && !!parts?.length && (
          <Link href={schedule + (scope ? "&" : "?") + "drafts"}>View drafts</Link>
        )}
        <button className="link" onClick={load}>
          <Icon name="history" />
          Refresh
        </button>
      </div>
    </section>
  );
}
