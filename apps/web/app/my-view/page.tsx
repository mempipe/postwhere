"use client";

import { useCallback, useRef, useState } from "react";

import { answer } from "../api";
import { useApi } from "../api-client";
import { useAuth } from "../auth-client";
import type { ChannelList } from "../channels";
import { PublicationItem, useAutoRefresh } from "../publications";
import {
  isWaiting,
  loadThrough,
  merged,
  schedulerWarning,
  type Page,
  type Publication,
  type Scheduler,
} from "../publishing";
import { SignIn } from "../sign-in";
import { ErrorText, Shell, useAnsweredSession } from "../ui";
import { aroundNow, combined, daysBefore, narrowed, type Schedule } from "./schedules";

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
  const [days, setDays] = useState(7);
  const [loaded, setLoaded] = useState<{
    schedules: Schedule[];
    failed: string[];
    from: Date;
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [organizationId, setOrganizationId] = useState("");
  const [profileId, setProfileId] = useState("");
  // Counts the refreshes and changes, so an answer that a later one has
  // overtaken is not shown.
  const latest = useRef(0);
  const applied = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    const from = daysBefore(new Date(), days);
    const listed = await client.organization.list().catch(() => null);
    const answers =
      listed?.data &&
      (await Promise.all(
        listed.data.map(async ({ id, name }) => {
          const organization = { id, name };
          const path = `/v1/orgs/${id}`;
          return {
            organization,
            answer: await answer(async () => {
              const [{ publications }, list, scheduler] = await Promise.all([
                loadThrough((cursor) => {
                  const query = new URLSearchParams({ planned_from: from.toISOString() });
                  if (cursor) query.set("cursor", cursor);
                  return api<Page>(`${path}/publications?${query}`);
                }, null),
                api<ChannelList>(`${path}/channels`),
                api<Scheduler>(`${path}/scheduler`),
              ]);
              return { organization, publications, list, scheduler };
            }),
          };
        }),
      ));
    if (request < applied.current) return;
    applied.current = request;
    if (answers) {
      setLoaded((shown) => ({ ...combined(shown?.schedules ?? [], answers), from }));
      setProblem(null);
    } else {
      setProblem(
        "Your organizations could not be loaded, so this may be missing work or out of date.",
      );
    }
  }, [api, client, days]);

  function show(changed: Publication) {
    applied.current = ++latest.current;
    setLoaded(
      (shown) =>
        shown && {
          ...shown,
          schedules: shown.schedules.map((schedule) =>
            schedule.organization.id === changed.organization_id
              ? { ...schedule, publications: merged(schedule.publications, [changed]) }
              : schedule,
          ),
        },
    );
  }

  const schedules = loaded?.schedules ?? [];
  useAutoRefresh(
    refresh,
    refresh,
    schedules.some(({ publications }) => publications.some(isWaiting)),
  );

  const { chosen, profile, publications } = narrowed(schedules, organizationId, profileId);
  const { ahead, earlier } = aroundNow(publications);
  const warning = schedules.map(({ scheduler }) => schedulerWarning(scheduler)).find(Boolean);

  function item(publication: Publication) {
    const owner = schedules.find(
      ({ organization }) => organization.id === publication.organization_id,
    );
    return (
      <PublicationItem
        key={publication.id}
        organizationId={publication.organization_id}
        organizationName={owner?.organization.name}
        publication={publication}
        channel={owner?.list.channels.find(({ id }) => id === publication.channel_id)}
        onChanged={(changed) => {
          if (changed) show(changed);
          refresh();
        }}
      />
    );
  }

  return (
    <section className="card">
      <div className="heading">
        <h2>My view</h2>
        <button className="ghost" onClick={refresh}>
          Refresh
        </button>
      </div>
      <p className="muted">
        What is planned in every organization you belong to. Times are in your browser&apos;s time
        zone.
      </p>
      {warning && (
        <div className="notice" role="alert">
          <p>{warning}</p>
        </div>
      )}
      {loaded && loaded.failed.length > 0 && (
        <div className="notice" role="alert">
          <p>
            This view is incomplete. The schedule of {loaded.failed.join(", ")} could not be loaded,
            so its work may be missing or out of date.
          </p>
        </div>
      )}
      <ErrorText error={problem} />
      {!loaded ? (
        !problem && <p className="muted">Loading…</p>
      ) : (
        <>
          {schedules.length > 1 && (
            <label>
              Organization
              <select
                value={chosen?.organization.id ?? ""}
                onChange={(event) => {
                  setOrganizationId(event.target.value);
                  setProfileId("");
                }}
              >
                <option value="">All organizations</option>
                {schedules.map(({ organization }) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {chosen && chosen.list.profiles.length > 0 && (
            <label>
              Profile
              <select
                value={profile?.id ?? ""}
                onChange={(event) => setProfileId(event.target.value)}
              >
                <option value="">All channels</option>
                {chosen.list.profiles.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {/* One list, so a card keeps its open form when it moves between the two parts. */}
          <ul className="list">
            <li key="ahead" className="part">
              <h3>Coming up</h3>
              {!ahead.length && <p className="muted">Nothing is waiting to go out.</p>}
            </li>
            {[
              ...ahead.map(item),
              <li key="earlier" className="part">
                <h3>Earlier</h3>
                {!earlier.length && (
                  <p className="muted">Nothing since {DAY.format(loaded.from)}.</p>
                )}
              </li>,
              ...earlier.map(item),
            ]}
          </ul>
          <p className="muted older">
            From {DAY.format(loaded.from)}.{" "}
            <button className="ghost" onClick={() => setDays(days + 30)}>
              Show 30 days earlier
            </button>
          </p>
        </>
      )}
    </section>
  );
}
