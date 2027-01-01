"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { Account } from "../account";
import { useOrganizations } from "../organizations";

/** Opens the organization used last, or the person's own settings. */
export default function Home() {
  const search = useSearchParams();
  const { parts, current } = useOrganizations();
  const router = useRouter();
  const settings = search.has("settings") || parts?.length === 0;
  // Links from before each organization had its own Today name it in the query.
  const named = search.get("org") ?? search.get("filter");
  const id = named ?? current?.organization.id;
  const profile = search.get("profile");
  useEffect(() => {
    if (settings || !id) return;
    router.replace(`/orgs/${id}${profile ? `?profile=${encodeURIComponent(profile)}` : ""}`);
  }, [settings, id, profile, router]);
  return settings ? <Account /> : <p className="muted">Loading…</p>;
}
