"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import {
  describeAction,
  detailsOf,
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
import { describeState, formatTime, problemOf, type Publication } from "../../../publishing";
import { SignIn } from "../../../sign-in";
import { ErrorText, Shell, useAnsweredSession } from "../../../ui";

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

interface Around {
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
  const [around, setAround] = useState<Around | null>(null);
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

  const load = useCallback(async () => {
    setLoading(true);
    const sent = await answer(async () => {
      const [first, list, found, keys] = await Promise.all([
        fetchPage(),
        api<ChannelList>(`/v1/orgs/${organizationId}/channels`),
        client.organization.getFullOrganization({ query: { organizationId } }),
        // Auth refuses anyone but an owner, and the log then shows the keys' ids.
        client.apiKey.list({ query: { organizationId } }),
      ]);
      if (!found.data) throw new Error("The organization's members could not be loaded.");
      const organization = found.data as unknown as Organization;
      const names: Names = new Map(
        organization.members.map(({ userId, user }) => [userId, user.name]),
      );
      for (const { id, name } of keys.data?.apiKeys ?? []) if (name) names.set(id, name);
      const accounts = new Map(list.channels.map((channel) => [channel.id, accountOf(channel)]));
      return { first, around: { organization: organization.name, names, accounts } };
    });
    setLoading(false);
    if (sent.kind === "answered") {
      setPage(sent.value.first);
      setAround(sent.value.around);
      setProblem(null);
    } else setProblem(loadProblem(sent));
  }, [api, client, fetchPage, organizationId]);

  useEffect(() => {
    load();
  }, [load]);

  async function loadOlder(cursor: string) {
    setLoading(true);
    const sent = await answer(() => fetchPage(cursor));
    setLoading(false);
    if (sent.kind !== "answered") return setProblem(loadProblem(sent));
    const older = sent.value;
    setProblem(null);
    setPage(
      (page) =>
        page && {
          activity: [...page.activity, ...older.activity],
          publications: [...page.publications, ...older.publications],
          next_cursor: older.next_cursor,
        },
    );
  }

  const publications = new Map(page?.publications.map((item) => [item.id, item]));
  const subject = publicationId ? publications.get(publicationId) : undefined;
  return (
    <section className="card">
      <div className="heading">
        <h2>{publicationId ? "History of a publication" : "Activity"}</h2>
        <button className="ghost" onClick={load} disabled={loading}>
          Refresh
        </button>
      </div>
      <p>
        <Link href={`/orgs/${organizationId}`}>{around?.organization ?? "The organization"}</Link>
        {publicationId && (
          <>
            {" · "}
            <Link href={`/orgs/${organizationId}/activity`}>All activity</Link>
          </>
        )}
      </p>
      <p className="muted">
        What people and API keys did, latest first.{" "}
        {!publicationId && "Each publication is shown with its text as it is now. "}
        Whether a post went out is on its card in the list of publications.
      </p>
      <ErrorText error={problem} />
      {around && subject && (
        <Subject publication={subject} account={around.accounts.get(subject.channel_id)} />
      )}
      {loading && !page && <p className="muted">Loading…</p>}
      {around && page && (
        <>
          {page.activity.length > 0 && (
            <ul className="list">
              {page.activity.map((entry) => (
                <Entry
                  key={entry.id}
                  entry={entry}
                  around={around}
                  // Narrowed to one publication, the page shows it once, above the list.
                  publication={
                    publicationId ? undefined : publications.get(entry.publication_id ?? "")
                  }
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
            page.activity.at(-1)?.action !== "create" && (
              <p className="muted">
                {page.activity.length
                  ? "Anything done before this was not kept."
                  : publicationId
                    ? "Nothing was kept about this publication."
                    : "Nothing yet."}
              </p>
            )
          )}
        </>
      )}
    </section>
  );
}

function loadProblem(sent: Parameters<typeof problemOf>[0]) {
  return sent.kind === "refused"
    ? problemOf(sent)
    : `The activity could not be loaded: ${sent.reason}`;
}

/** The publication the page is narrowed to, as it is now. */
function Subject({
  publication,
  account,
}: {
  publication: Publication;
  account: string | undefined;
}) {
  const { label, tone } = describeState(publication, new Date(), account);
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
  around: { names, accounts },
  publication,
}: {
  entry: ActivityEntry;
  around: Around;
  publication: Publication | undefined;
}) {
  const record = entry.manual_record_id ? recordOf(entry) : null;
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
      ) : publication ? (
        <>
          <p className="body clamped">{publication.body}</p>
          <p className="muted">
            {accounts.get(publication.channel_id)}
            {" · "}
            <Link
              href={`/orgs/${publication.organization_id}/activity?publication=${publication.id}`}
            >
              History
            </Link>
          </p>
        </>
      ) : (
        detailsOf(entry).map(({ label, value, field }) => (
          <div key={label} className="detail">
            <span className="muted">{label}</span>
            {field === "remote_url" ? <PostLink url={value} /> : <p className="body">{value}</p>}
          </div>
        ))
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
