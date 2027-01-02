"use client";

import { useState, type FormEvent, type ReactNode } from "react";

import { ApiError, useApi } from "./api-client";
import { accessEnds, formatTime } from "./publishing";
import { daysBefore } from "./schedules";
import { ErrorText, useAction } from "./ui";

export interface Channel {
  id: string;
  provider: "mastodon" | "threads" | "linkedin_profile" | "linkedin_page";
  handle: string | null;
  status: "active" | "disconnected" | "access_revoked";
  /** When a person has to have connected it again. Null when Postwhere renews its access. */
  access_expires_at: string | null;
}

/** What an operator connects, as its paths in API and Web name it. */
export type Connection = "mastodon" | "threads" | "linkedin-profile" | "linkedin-page";

/** A named group of channels, per 00016 D2. A channel can be in several. */
export interface Profile {
  id: string;
  name: string;
  channel_ids: string[];
}

export interface ChannelList {
  channels: Channel[];
  profiles: Profile[];
  /** Whether Threads can send the browser back, so Connect Threads works. */
  threads_redirect: boolean;
  /** Whether API has the LinkedIn app that connects each. */
  linkedin_profiles: boolean;
  linkedin_pages: boolean;
}

export const PROVIDER: Record<Channel["provider"], string> = {
  mastodon: "Mastodon",
  threads: "Threads",
  linkedin_profile: "LinkedIn (profile)",
  linkedin_page: "LinkedIn (page)",
};

/** The account a channel posts to, as a reason names it. */
export function accountOf(channel: Channel) {
  return `${channel.handle ?? "the account"} on ${PROVIDER[channel.provider]}`;
}

/** Who can renew access to a channel. Another person's approval connects their own profile. */
export function reconnects({ provider, handle }: Channel) {
  const person = provider === "linkedin_profile" ? handle : null;
  return `connects the account again${person ? `, signed in to LinkedIn as ${person}` : ""}`;
}

/** Access that ends within two weeks of `now`, per 00030 D7. */
export function accessEndsSoon(channel: Channel, now: Date) {
  return accessEnds(channel, daysBefore(now, -14));
}

/** Warns that access to the account ends before a post to it goes out. */
export function AccessEnds({ channel, at }: { channel: Channel | undefined; at: string | Date }) {
  const ends = channel && accessEnds(channel, at);
  return ends ? (
    <p className="error">
      Postwhere’s access to {accountOf(channel)} {Date.parse(ends) <= Date.now() ? "ended" : "ends"}{" "}
      {formatTime(ends)}, before this goes out. It fails unless an owner or admin first{" "}
      {reconnects(channel)}.
    </p>
  ) : null;
}

function Standing({ channel }: { channel: Channel }) {
  const now = new Date();
  const ends = channel.access_expires_at;
  const soon = accessEndsSoon(channel, now);
  let says = STATUS[channel.status];
  if (channel.status === "active" && ends) {
    says = accessEnds(channel, now)
      ? `Access ended ${formatTime(ends)}. Connect the account again.`
      : `Can publish until ${formatTime(ends)}.${soon ? " Connect the account again before then." : ""}`;
  }
  return <span className={channel.status === "active" && !soon ? "muted" : "error"}>{says}</span>;
}

export const STATUS: Record<Channel["status"], string> = {
  active: "Can publish",
  disconnected: "Not connected",
  access_revoked: "Access revoked. Connect the account again.",
};

/** What to show for each error code API may answer to a pasted Threads token. */
const TOKEN_REFUSED: Record<string, string> = {
  authorization_refused:
    "Threads does not accept this token. Generate a new one in Meta's dashboard, and copy all of it.",
  token_not_usable:
    "This token cannot publish, or expires within a day. Add the threads_content_publish permission to your Meta app, then generate a new token with its User Token Generator.",
  instance_unavailable: "Threads did not answer as expected. Try again.",
};

/** Where the organization is kept while the browser is at the provider. */
export function pendingConnection(connection: Connection, authorizationId: string) {
  return `postwhere:${connection}:${authorizationId}`;
}

export function Channels({
  organizationId,
  canConnect,
  list,
  reload,
}: {
  organizationId: string;
  canConnect: boolean;
  list: ChannelList | null;
  reload: () => Promise<void>;
}) {
  const api = useApi();
  const [instance, setInstance] = useState("");
  const [threadsToken, setThreadsToken] = useState("");
  const { pending, error, run } = useAction();

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(async () => {
      try {
        const authorization = await api<{ id: string; authorize_url: string }>(
          `/v1/orgs/${organizationId}/channels/mastodon/authorizations`,
          { method: "POST", body: { instance } },
        );
        sessionStorage.setItem(pendingConnection("mastodon", authorization.id), organizationId);
        window.location.assign(authorization.authorize_url);
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === "invalid_body") {
          throw new Error("Enter the instance's address, such as mastodon.social.");
        }
        if (caught instanceof ApiError && caught.code === "instance_unavailable") {
          throw new Error(`${instance} did not answer as a Mastodon instance does.`);
        }
        throw caught;
      }
    });
  }

  function redirect(connection: Connection) {
    run(async () => {
      const authorization = await api<{ id: string; authorize_url: string }>(
        `/v1/orgs/${organizationId}/channels/${connection}/authorizations`,
        { method: "POST" },
      );
      sessionStorage.setItem(pendingConnection(connection, authorization.id), organizationId);
      window.location.assign(authorization.authorize_url);
    });
  }

  function connectThreadsWithToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(async () => {
      try {
        await api(`/v1/orgs/${organizationId}/channels/threads/token`, {
          method: "POST",
          body: { access_token: threadsToken },
        });
      } catch (caught) {
        const known = caught instanceof ApiError ? TOKEN_REFUSED[caught.code] : undefined;
        throw known ? new Error(known) : caught;
      }
      setThreadsToken("");
      await reload();
    });
  }

  return (
    <section className="card" id="channels" tabIndex={-1}>
      <h2>Channels</h2>
      {list?.channels.length ? (
        <ul className="list">
          {list.channels.map((channel) => (
            <li key={channel.id}>
              <span>
                {channel.handle ?? "Never connected"}{" "}
                <span className="muted">{PROVIDER[channel.provider]}</span>
              </span>
              <Standing channel={channel} />
            </li>
          ))}
        </ul>
      ) : (
        list && <p>No channels yet.</p>
      )}
      {canConnect ? (
        <>
          <form onSubmit={connect} className="row">
            <label className="grow">
              Mastodon instance
              <input
                placeholder="Such as mastodon.social"
                value={instance}
                required
                onChange={(event) => setInstance(event.target.value)}
              />
            </label>
            <button type="submit" disabled={pending}>
              Connect Mastodon
            </button>
          </form>
          {list?.linkedin_profiles && (
            <Redirect
              label="Connect LinkedIn profile"
              pending={pending}
              onClick={() => redirect("linkedin-profile")}
            >
              Your own LinkedIn profile, posting as you
            </Redirect>
          )}
          {list?.linkedin_pages && (
            <Redirect
              label="Connect LinkedIn pages"
              pending={pending}
              onClick={() => redirect("linkedin-page")}
            >
              LinkedIn pages you manage, posting as the company
            </Redirect>
          )}
          {list && !(list.linkedin_profiles && list.linkedin_pages) && (
            <p className="muted">
              {list.linkedin_profiles
                ? "Connecting LinkedIn pages needs a second LinkedIn app."
                : list.linkedin_pages
                  ? "Connecting a LinkedIn profile needs a second LinkedIn app."
                  : "Connecting LinkedIn needs your own LinkedIn app."}{" "}
              <a
                href="https://github.com/mempipe/postwhere#connect-a-linkedin-account"
                target="_blank"
                rel="noreferrer"
              >
                How to set one up
              </a>
            </p>
          )}
          {list?.threads_redirect && (
            <Redirect label="Connect Threads" pending={pending} onClick={() => redirect("threads")}>
              Threads, through Meta
            </Redirect>
          )}
          <form onSubmit={connectThreadsWithToken} className="row">
            <label className="grow">
              Threads access token
              <input
                type="password"
                autoComplete="off"
                value={threadsToken}
                required
                onChange={(event) => setThreadsToken(event.target.value)}
              />
            </label>
            <button type="submit" disabled={pending}>
              Connect Threads with a token
            </button>
          </form>
          <p className="muted">
            A Threads token comes from your own Meta app.{" "}
            <a
              href="https://github.com/mempipe/postwhere#connect-a-threads-account"
              target="_blank"
              rel="noreferrer"
            >
              How to get one
            </a>
          </p>
          <p className="muted">
            Connecting an account the organization already has reconnects its channel.
          </p>
        </>
      ) : (
        <p className="muted">Only an owner or admin connects or reconnects a channel.</p>
      )}
      <ErrorText error={error} />
    </section>
  );
}

function Redirect({
  label,
  pending,
  onClick,
  children,
}: {
  label: string;
  pending: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <div className="row">
      <span className="muted grow">{children}</span>
      <button type="button" onClick={onClick} disabled={pending}>
        {label}
      </button>
    </div>
  );
}
