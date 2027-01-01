"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import {
  describeAction,
  detailsOf,
  keyName,
  nameOf,
  recordOf,
  type ActivityEntry,
  type ActivityPage,
  type Names,
} from "../../../activity";
import { answer } from "../../../api";
import { useApi } from "../../../api-client";
import { useAuth } from "../../../auth-client";
import { accountOf, type ChannelList } from "../../../channels";
import type { Organization } from "../../../members";
import {
  describeState,
  formatTime,
  placeName,
  problemOf,
  type Publication,
  type Reminder,
} from "../../../publishing";
import { SignIn } from "../../../sign-in";
import { ErrorText, Shell, useAnsweredSession } from "../../../ui";
import { useApprovalTime } from "../../../use-approval-time";

export default function ActivityPageRoute() {
  const { organizationId } = useParams<{ organizationId: string }>();
  const publicationId = useSearchParams().get("publication");
  const { session, answered } = useAnsweredSession();
  if (!answered) {
    return (
      <Shell>
        <p className="muted">Loading…</p>
      </Shell>
    );
  }
  return (
    <Shell>
      {session.data ? (
        <ActivityLog
          key={`${session.data.user.id} ${organizationId} ${publicationId}`}
          organizationId={organizationId}
          publicationId={publicationId}
        />
      ) : (
        <SignIn />
      )}
    </Shell>
  );
}

/** What the log's ids stand for, which Auth and the channel list know. */
interface Labels {
  organization: string;
  names: Names;
  accounts: Map<string, string>;
}

function ActivityLog({
  organizationId,
  publicationId,
}: {
  organizationId: string;
  /** Null for the whole organization. */
  publicationId: string | null;
}) {
  const api = useApi();
  const { client } = useAuth();
  // Null until loaded. The entries show without them, so a failure hides none.
  const [labels, setLabels] = useState<Labels | null>(null);
  const [unnamed, setUnnamed] = useState(false);
  const [page, setPage] = useState<ActivityPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);

  const fetchPage = useCallback(
    (cursor?: string) => {
      const query = new URLSearchParams({
        ...(publicationId && { publication_id: publicationId }),
        ...(cursor && { cursor }),
      });
      return api<ActivityPage>(`/v1/orgs/${organizationId}/activity?${query}`);
    },
    [api, organizationId, publicationId],
  );

  const fetchLabels = useCallback(async (): Promise<Labels> => {
    const [list, found, keys] = await Promise.all([
      api<ChannelList>(`/v1/orgs/${organizationId}/channels`),
      client.organization.getFullOrganization({ query: { organizationId } }),
      // Auth refuses anyone but an owner, and the log then shows the keys' ids.
      client.apiKey.list({ query: { organizationId } }),
    ]);
    if (!found.data || (keys.error && keys.error.status !== 403)) {
      throw new Error("Auth did not answer with the names.");
    }
    const organization = found.data as unknown as Organization;
    const names: Names = new Map(
      organization.members.map(({ userId, user }) => [userId, user.name]),
    );
    for (const { id, name, start } of keys.data?.apiKeys ?? []) {
      if (name) names.set(id, keyName(name, start));
    }
    const accounts = new Map(list.channels.map((channel) => [channel.id, accountOf(channel)]));
    return { organization: organization.name, names, accounts };
  }, [api, client, organizationId]);

  const fail = useCallback((sent: Unanswered) => {
    setProblem(loadProblem(sent));
    // Refused, such as after leaving the organization, the page may no longer show it.
    if (sent.kind === "refused") setPage(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const [first, named] = await Promise.all([
      answer(() => fetchPage()),
      answer(() => fetchLabels()),
    ]);
    setLoading(false);
    if (first.kind === "answered") {
      setPage(first.value);
      setProblem(null);
    } else fail(first);
    if (named.kind === "answered") setLabels(named.value);
    setUnnamed(first.kind === "answered" && named.kind !== "answered");
  }, [fail, fetchLabels, fetchPage]);

  useEffect(() => {
    load();
  }, [load]);

  async function loadOlder(cursor: string) {
    setLoading(true);
    const sent = await answer(() => fetchPage(cursor));
    setLoading(false);
    if (sent.kind !== "answered") return fail(sent);
    const older = sent.value;
    setProblem(null);
    setPage(
      (page) =>
        page && {
          activity: [...page.activity, ...older.activity],
          publications: [...page.publications, ...older.publications],
          reminders: [...page.reminders, ...older.reminders],
          next_cursor: older.next_cursor,
        },
    );
  }

  const publications = new Map(page?.publications.map((item) => [item.id, item]));
  const reminders = new Map(page?.reminders.map((item) => [item.id, item]));
  const subject = publicationId ? publications.get(publicationId) : undefined;
  return (
    <section className="card">
      <div className="heading">
        <h1>{publicationId ? "History of a publication" : "Activity"}</h1>
        <button className="ghost" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>
      <p>
        <Link href={`/orgs/${organizationId}`}>{labels?.organization ?? "The organization"}</Link>
        {publicationId && (
          <>
            {" · "}
            <Link href={`/orgs/${organizationId}/activity`}>All activity</Link>
          </>
        )}
      </p>
      <p className="muted">
        What people and API keys did, latest first. Whether a post went out is on its card in the
        list of publications.
      </p>
      <ErrorText error={problem} />
      <ErrorText
        error={
          unnamed
            ? "Names could not be loaded, so some may be missing or out of date. Refresh to try again."
            : null
        }
      />
      {subject && (
        <Subject publication={subject} account={labels?.accounts.get(subject.channel_id)} />
      )}
      {loading && !page && <p className="muted">Loading…</p>}
      {page && (
        <>
          {page.activity.length > 0 && (
            <ul className="list">
              {page.activity.map((entry) => (
                <Entry
                  key={entry.id}
                  entry={entry}
                  labels={labels}
                  // Narrowed to one publication, the page shows it once, above the list.
                  publication={
                    publicationId ? undefined : publications.get(entry.publication_id ?? "")
                  }
                  reminder={reminders.get(entry.reminder_id ?? "")}
                />
              ))}
            </ul>
          )}
          {page.next_cursor ? (
            <button
              className="ghost older"
              onClick={() => loadOlder(page.next_cursor!)}
              disabled={loading}
            >
              Show older
            </button>
          ) : (
            (!publicationId || page.activity.at(-1)?.action !== "create") && (
              <p className="muted">Anything done before Postwhere started this log is not in it.</p>
            )
          )}
        </>
      )}
    </section>
  );
}

type Unanswered = Parameters<typeof problemOf>[0];

function loadProblem(sent: Unanswered) {
  if (sent.kind === "unconfirmed") return `The activity could not be loaded: ${sent.reason}`;
  return sent.code === "not_found"
    ? "This organization does not exist, or you are not a member."
    : problemOf(sent);
}

/** The publication the page is narrowed to, as it is now. */
function Subject({
  publication,
  account,
}: {
  publication: Publication;
  account: string | undefined;
}) {
  const now = useApprovalTime([publication]);
  const { label, tone } = describeState(publication, now, account);
  return (
    <div className="publication subject">
      <div className="head">
        <span className={`state ${tone}`}>{label}</span>
        <span className="muted">
          {formatTime(publication.planned_at)}
          {account && ` · ${account}`}
        </span>
      </div>
      <p className="body">{publication.body}</p>
    </div>
  );
}

function Entry({
  entry,
  labels,
  publication,
  reminder,
}: {
  entry: ActivityEntry;
  labels: Labels | null;
  /** The publication acted on, where the page does not show it above the list. */
  publication: Publication | undefined;
  /** The reminder acted on, as it is now. */
  reminder: Reminder | undefined;
}) {
  const names = labels?.names ?? null;
  const account = publication && labels?.accounts.get(publication.channel_id);
  const record = entry.manual_record_id ? recordOf(entry) : null;
  const details = detailsOf(entry);
  const current = publication ?? reminder;
  if (current && !entry.changes.body) {
    details.push({ label: "Text now", value: current.body, field: "body" });
  }
  return (
    <li className="publication">
      <div className="head">
        <span>
          <strong>{nameOf(entry.actor_id, names)}</strong> {describeAction(entry)}
        </span>
        <span className="muted">{formatTime(entry.at)}</span>
      </div>
      {record ? (
        <>
          <p className="muted">
            {record.account} on {record.network} · Went live {formatTime(record.published_at)}
          </p>
          <p className="body">{record.body}</p>
          <PostLink url={record.remote_url} />
          {entry.action === "remove" && (
            <p className="muted">First recorded by {nameOf(record.reported_by, names)}.</p>
          )}
        </>
      ) : (
        <>
          {publication && (
            <p className="muted">
              {account && `${account} · `}
              <Link
                href={`/orgs/${publication.organization_id}/activity?publication=${publication.id}`}
              >
                History
              </Link>
            </p>
          )}
          {/* The entry that planned it names the place itself. */}
          {reminder && entry.action !== "create" && <p className="muted">{placeName(reminder)}</p>}
          {details.map(({ label, value, field }) => (
            <div key={label} className="detail">
              <span className="muted">{label}</span>
              {field === "remote_url" ? (
                <PostLink url={value} />
              ) : (
                // Only a publication has a History, which shows the whole text.
                <p className={`body ${publication ? "clamped" : ""}`}>{value}</p>
              )}
            </div>
          ))}
        </>
      )}
    </li>
  );
}

function PostLink({ url }: { url: string }) {
  return /^https?:\/\//i.test(url) ? (
    <a href={url} target="_blank" rel="noreferrer">
      {url}
    </a>
  ) : (
    <p className="body">{url}</p>
  );
}
