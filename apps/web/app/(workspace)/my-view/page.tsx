"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { answer } from "../../api";
import { useApi } from "../../api-client";
import { useOrganizations } from "../../organizations";

/** Sends a link to the combined schedule, which 00028 replaced, to one organization's. */
export default function CombinedSchedule() {
  const search = useSearchParams();
  const { parts, current } = useOrganizations();
  const api = useApi();
  const router = useRouter();
  const item = search.get("item");
  const named = search.get("org") ?? search.get("filter");
  const shown = parts?.find(({ schedule }) =>
    [...(schedule?.publications ?? []), ...(schedule?.reminders ?? [])].some(
      ({ id }) => id === item,
    ),
  );
  const loading = !parts || parts.some(({ schedule, failed }) => !schedule && !failed);
  // A schedule leaves out old publications, so API is asked who has one.
  const asking = !named && !loading && !shown && item?.startsWith("pub_");
  const [found, setFound] = useState<{ owner?: string } | null>(null);
  useEffect(() => {
    if (!asking) return;
    Promise.all(
      parts!.map(async ({ organization: { id } }) => {
        const sent = await answer(() => api(`/v1/orgs/${id}/publications/${item}`));
        return sent.kind === "answered" ? id : undefined;
      }),
    ).then((owners) => setFound({ owner: owners.find(Boolean) }));
  }, [api, asking, item]);
  const unknown = item && (loading || (asking && !found));
  const id =
    named ?? shown?.organization.id ?? found?.owner ?? (unknown ? null : current?.organization.id);
  useEffect(() => {
    if (!parts) return;
    if (!parts.length) return router.replace("/");
    if (!id) return;
    const query = new URLSearchParams();
    for (const name of ["profile", "item"]) {
      const value = search.get(name);
      if (value) query.set(name, value);
    }
    if (search.has("drafts")) query.set("show", "drafts");
    router.replace(`/orgs/${id}/schedule${query.size ? `?${query}` : ""}`);
  }, [parts, id, router, search]);
  return <p className="muted">Loading…</p>;
}
