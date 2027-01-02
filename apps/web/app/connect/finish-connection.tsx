"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { ApiError, useApi } from "../api-client";
import { useAuth } from "../auth-client";
import { pendingConnection, type Connection } from "../channels";
import { Shell } from "../shell";

/** An approval that API accepted, for what is left to do with it. */
export interface Approved {
  organizationId: string;
  authorizationId: string;
  /** Channels in organization settings. */
  channels: string;
}

/**
 * Where a provider sends the browser after the operator approves Postwhere:
 * hands the code to API, then returns to Channels in organization settings,
 * or shows what `next` makes of API's answer.
 */
export function FinishConnection<T>({
  connection,
  path = connection,
  where,
  refused,
  next,
}: {
  connection: Connection;
  /** Where API takes the code, when not at the connection's own path. */
  path?: string;
  /** The provider, as "the instance" or "Threads". */
  where: string;
  /** What to show for each error code the provider or API may answer. */
  refused: Record<string, string>;
  next?: (answer: T, approved: Approved) => ReactNode;
}) {
  const { client } = useAuth();
  const session = client.useSession();
  const api = useApi();
  const router = useRouter();
  const [problem, setProblem] = useState<{ message: string; channels: string | null } | null>(null);
  const [rest, setRest] = useState<ReactNode>(null);
  // A code works once, and React runs an effect twice in development.
  const started = useRef(false);

  useEffect(() => {
    if (!session.data || started.current) return;
    started.current = true;
    const query = new URLSearchParams(window.location.search);
    const state = query.get("state");
    const code = query.get("code");
    const organizationId = state && sessionStorage.getItem(pendingConnection(connection, state));
    const channels = organizationId ? `/orgs/${organizationId}?settings#channels` : null;
    const error = query.get("error");
    if (error) {
      setProblem({
        message:
          refused[error] ?? `Postwhere was not approved at ${where}, so nothing was connected.`,
        channels,
      });
      return;
    }
    if (!state || !code || !organizationId || !channels) {
      setProblem({
        message: "In this tab, start again from Channels in organization settings.",
        channels,
      });
      return;
    }
    // The provider may have consumed the code even if no answer reaches us.
    sessionStorage.removeItem(pendingConnection(connection, state));
    api<T>(`/v1/orgs/${organizationId}/channels/${path}`, {
      method: "POST",
      body: { authorization_id: state, code },
    })
      .then((answer) => {
        if (next) setRest(next(answer, { organizationId, authorizationId: state, channels }));
        else router.replace(channels);
      })
      .catch((caught) => {
        const known = caught instanceof ApiError ? refused[caught.code] : undefined;
        setProblem({
          message: known ?? (caught instanceof Error ? caught.message : String(caught)),
          channels,
        });
      });
  }, [api, connection, next, path, refused, router, session.data, where]);

  return (
    <Shell>
      {session.isPending ? (
        <p className="muted">Loading…</p>
      ) : !session.data ? (
        <p>
          <a href="/">Sign in</a>, then start again from Channels in organization settings.
        </p>
      ) : problem ? (
        <>
          <p className="error">{problem.message}</p>
          <Link replace href={problem.channels ?? "/?settings"}>
            {problem.channels ? "Back to Channels" : "Open settings"}
          </Link>
        </>
      ) : (
        (rest ?? <p className="muted">Connecting the account…</p>)
      )}
    </Shell>
  );
}
