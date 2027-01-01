"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ApiError, useApi } from "../api-client";
import { useAuth } from "../auth-client";
import { pendingConnection, type Channel } from "../channels";
import { Shell } from "../ui";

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
  const [problem, setProblem] = useState<string | null>(null);
  // A code works once, and React runs an effect twice in development.
  const started = useRef(false);

  useEffect(() => {
    if (!session.data || started.current) return;
    started.current = true;
    const query = new URLSearchParams(window.location.search);
    const state = query.get("state");
    const code = query.get("code");
    if (query.get("error")) {
      setProblem(`Postwhere was not approved at ${where}, so nothing was connected.`);
      return;
    }
    const organizationId = state && sessionStorage.getItem(pendingConnection(provider, state));
    if (!state || !code || !organizationId) {
      setProblem("In this tab, start again from Channels in organization settings.");
      return;
    }
    api(`/v1/orgs/${organizationId}/channels/${provider}`, {
      method: "POST",
      body: { authorization_id: state, code },
    })
      .then(() => {
        sessionStorage.removeItem(pendingConnection(provider, state));
        router.replace(`/orgs/${organizationId}?settings#channels`);
      })
      .catch((caught) => {
        const known = caught instanceof ApiError ? refused[caught.code] : undefined;
        setProblem(known ?? (caught instanceof Error ? caught.message : String(caught)));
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
        <p className="error">{problem}</p>
      ) : (
        <p className="muted">Connecting the account…</p>
      )}
    </Shell>
  );
}
