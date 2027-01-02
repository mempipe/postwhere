"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { useOrganizations } from "../../organizations";

/** Sends a link to the combined schedule, which 00028 replaced, to one organization's. */
export default function CombinedSchedule() {
  const search = useSearchParams();
  const { parts, current } = useOrganizations();
  const router = useRouter();
  const item = search.get("item");
  const named = search.get("org") ?? search.get("filter");
  const owner = parts?.find(({ schedule }) =>
    [...(schedule?.publications ?? []), ...(schedule?.reminders ?? [])].some(
      ({ id }) => id === item,
    ),
  );
  const loading = !parts || parts.some(({ schedule, failed }) => !schedule && !failed);
  const id = named ?? owner?.organization.id ?? (item && loading ? null : current?.organization.id);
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
