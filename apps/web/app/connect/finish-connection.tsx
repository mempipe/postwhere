"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ApiError, useApi } from "../api-client";
import { useAuth } from "../auth-client";
import { pendingConnection, type Channel } from "../channels";
import { Shell } from "../shell";

/**
 * Where a provider sends the browser after the operator approves Postwhere:
 * hands the code to API, then returns to Channels in organization settings.
 */
export function FinishConnection({
  provider,
  where,
  refused,
}: {
  provider: Channel["provider"];
  /** The provider, as "the instance" or "Threads". */
  where: string;
  /** What to show for each error code API may answer. */
  refused: Record<string, string>;
}) {
  const { client } = useAuth();
  const session = client.useSession();
  const api = useApi();
  const router = useRouter();
  const [problem, setProblem] = useState<{ message: string; channels: string | null } | null>(null);
  // A code works once, and React runs an effect twice in development.
  const started = useRef(false);

  useEffect(() => {
    if (!session.data || started.current) return;
    started.current = true;
    const query = new URLSearchParams(window.location.search);
    const state = query.get("state");
    const code = query.get("code");
    const organizationId = state && sessionStorage.getItem(pendingConnection(provider, state));
    const channels = organizationId ? `/orgs/${organizationId}?settings#channels` : null;
    if (query.get("error")) {
      setProblem({
        message: `Postwhere was not approved at ${where}, so nothing was connected.`,
        channels,
      });
      return;
    }
    if (!state || !code || !channels) {
      setProblem({
        message: "In this tab, start again from Channels in organization settings.",
        channels,
      });
      return;
    }
    // The provider may have consumed the code even if no answer reaches us.
    sessionStorage.removeItem(pendingConnection(provider, state));
    api(`/v1/orgs/${organizationId}/channels/${provider}`, {
      method: "POST",
      body: { authorization_id: state, code },
    })
      .then(() => router.replace(channels))
      .catch((caught) => {
        const known = caught instanceof ApiError ? refused[caught.code] : undefined;
        setProblem({
          message: known ?? (caught instanceof Error ? caught.message : String(caught)),
          channels,
        });
      });
  }, [api, provider, refused, router, session.data, where]);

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
        <p className="muted">Connecting the account…</p>
      )}
    </Shell>
  );
}
