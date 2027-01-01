"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";

import { answer, type Answer } from "../api";
import { useApi } from "../api-client";
import { useAuth } from "../auth-client";
import { PublicationItem, useAutoRefresh } from "../publications";
import {
  canStillGoOut,
  schedulerWarning,
  type Publication,
  type Reminder,
  type Scheduler,
} from "../publishing";
import { ReminderItem } from "../reminders";
import { SignIn } from "../sign-in";
import { Dateline, Initials, Icon, ErrorText, Shell, useAnsweredSession } from "../ui";
import {
  answered,
  byProgress,
  changed,
  daysBefore,
  listed,
  loadSchedule,
  narrowed,
  remindersChanged,
  type Part,
} from "./schedules";

const DAY = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });

export default function MyViewPage() {
  const { session, answered } = useAnsweredSession();
  if (!answered) {
    return (
      <Shell>
        <p className="muted">Loading…</p>
      </Shell>
    );
  }
  return <Shell>{session.data ? <MyView key={session.data.user.id} /> : <SignIn />}</Shell>;
}

function MyView() {
  const api = useApi();
  const { client } = useAuth();
  // Null until Auth first lists the organizations.
  const [parts, setParts] = useState<Part[] | null>(null);
  const [scheduler, setScheduler] = useState<Answer<Scheduler> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [organizationId, setOrganizationId] = useState("");
  const [profileId, setProfileId] = useState("");
  // What became of a reminder, once its card is gone.
  const [said, setSaid] = useState<string | null>(null);
  // Where the finished publications start.
  const start = useRef(daysBefore(new Date(), 7));
  const waited = useRef(new Map<string, string>());
  // Numbers the refreshes and changes, so an older answer never replaces a newer one.
  const latest = useRef(0);
  const seen = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    const from = start.current;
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
        organizations.map(({ id, name }) => ({ id, name })),
      ),
    );
    for (const { id } of organizations) {
      answer(() => loadSchedule(api, id, from, waited.current)).then((sent) =>
        setParts((parts) => parts && answered(parts, id, request, sent)),
      );
    }
    // One status for the whole installation, so any organization can ask for it.
    if (organizations.length) {
      const sent = await answer(() => api<Scheduler>(`/v1/orgs/${organizations[0].id}/scheduler`));
      if (request >= seen.current) setScheduler(sent);
    }
  }, [api, client]);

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

  useAutoRefresh(
    refresh,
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
        publication={publication}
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

  return (
    <section className="schedule">
      <header className="page-heading">
        <div>
          <Dateline />
          <h1>My view</h1>
        </div>
        <button className="ghost" onClick={refresh}>
          <Icon name="history" /> Refresh
        </button>
      </header>
      {warning && (
        <div className="notice" role="alert">
          <p>{warning}</p>
        </div>
      )}
      {failed.length > 0 && (
        <div className="notice" role="alert">
          <p>
            This view is incomplete. It may be missing work, or show it out of date, because this
            could not be loaded: {names(failed)}.
          </p>
        </div>
      )}
      <ErrorText error={problem} />
      {!parts ? (
        !problem && <p className="muted">Loading…</p>
      ) : !parts.length ? (
        <p>
          You have no organizations yet. <Link href="/">Create one</Link> to start publishing.
        </p>
      ) : (
        <>
          {parts.length > 1 && (
            <div className="filters" role="group" aria-label="Organization">
              {[
                { id: "", name: "All organizations" },
                ...parts.map((part) => part.organization),
              ].map(({ id, name }) => (
                <button
                  key={id}
                  aria-pressed={(chosen?.organization.id ?? "") === id}
                  onClick={() => {
                    setOrganizationId(id);
                    setProfileId("");
                  }}
                >
                  {id && <Initials name={name} />}
                  {name}
                </button>
              ))}
            </div>
          )}
          {chosen?.schedule && chosen.schedule.list.profiles.length > 0 && (
            <div className="filters" role="group" aria-label="Profile">
              {[{ id: "", name: "All channels" }, ...chosen.schedule.list.profiles].map(
                ({ id, name }) => (
                  <button
                    key={id}
                    aria-pressed={(profile?.id ?? "") === id}
                    onClick={() => setProfileId(id)}
                  >
                    {name}
                  </button>
                ),
              )}
            </div>
          )}
          {profile && reminders.length > 0 && (
            <p className="muted">
              Posts to publish by hand are in no profile, so all of them show.
            </p>
          )}
          <p className="muted said" role="status">
            {said}
          </p>
          {loading.length > 0 && <p className="muted">Loading {names(loading)}…</p>}
          {/* One list, so a card keeps its open form when it moves between the two parts. */}
          <ul className="timeline">
            {[
              <li key="unfinished" className="part">
                <h2>Waiting</h2>
                {complete && !unfinished.length && <p className="muted">Nothing is waiting.</p>}
              </li>,
              ...unfinished.map(item),
              <li key="finished" className="part">
                <h2>Finished</h2>
                {from && (
                  <p className="muted">
                    {complete && !finished.length ? "Nothing planned" : "Planned"} since{" "}
                    {DAY.format(from)}.
                  </p>
                )}
              </li>,
              ...finished.map(item),
            ]}
          </ul>
          <button
            className="ghost older"
            onClick={() => {
              start.current = daysBefore(start.current, 30);
              refresh();
            }}
          >
            Show 30 days earlier
          </button>
        </>
      )}
      <p className="muted footnote">
        Times are in your browser’s time zone. Posts recorded by hand appear on the organization’s
        page.
      </p>
    </section>
  );
}
