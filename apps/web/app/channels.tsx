"use client";

import { useState, type FormEvent } from "react";

import { ApiError, useApi } from "./api-client";
import { ErrorText, useAction } from "./ui";

export interface Channel {
  id: string;
  provider: "mastodon" | "threads";
  handle: string | null;
  status: "active" | "disconnected" | "access_revoked";
}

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
}

export const PROVIDER: Record<Channel["provider"], string> = {
  mastodon: "Mastodon",
  threads: "Threads",
};

/** The account a channel posts to, as a reason names it. */
export function accountOf(channel: Channel) {
  return `${channel.handle ?? "the account"} on ${PROVIDER[channel.provider]}`;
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
export function pendingConnection(provider: Channel["provider"], authorizationId: string) {
  return `postwhere:${provider}:${authorizationId}`;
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

  function connectThreads() {
    run(async () => {
      const authorization = await api<{ id: string; authorize_url: string }>(
        `/v1/orgs/${organizationId}/channels/threads/authorizations`,
        { method: "POST" },
      );
      sessionStorage.setItem(pendingConnection("threads", authorization.id), organizationId);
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
                <span className="muted">{channel.provider}</span>
              </span>
              <span className={channel.status === "active" ? "muted" : "error"}>
                {STATUS[channel.status]}
              </span>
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
          {list?.threads_redirect && (
            <div className="row">
              <span className="muted grow">Threads, through Meta</span>
              <button type="button" onClick={connectThreads} disabled={pending}>
                Connect Threads
              </button>
            </div>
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
