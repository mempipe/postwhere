import type { Answer, ApiRequest } from "../api.ts";
import type { ChannelList, Profile } from "../channels.tsx";
import { chronological, loadThrough, merged, type Page, type Publication } from "../publishing.ts";

export interface Organization {
  id: string;
  name: string;
}

export interface Schedule {
  publications: Publication[];
  list: ChannelList;
  /** Finished publications planned before this are left out. */
  from: Date;
}

/** One organization's part of My view, from requests that named it alone. */
export interface Part {
  organization: Organization;
  /** Null until it first loads. */
  schedule: Schedule | null;
  failed: boolean;
  /** The newest request or change it shows. An older answer says less. */
  seen: number;
}

function isFinished({ state }: Publication): boolean {
  return ["published", "failed", "cancelled"].includes(state);
}

/**
 * One organization's schedule. `waited` holds the id and organization of every
 * publication this page has shown unfinished. One that finished since then stays
 * in view, however old it is, so a person sees what became of it and an open
 * form does not vanish.
 */
export async function loadSchedule(
  api: <T>(path: string, request?: ApiRequest) => Promise<T>,
  organizationId: string,
  from: Date,
  waited: Map<string, string>,
): Promise<Schedule> {
  const path = `/v1/orgs/${organizationId}`;
  const [{ publications }, list] = await Promise.all([
    loadThrough((cursor) => {
      const query = new URLSearchParams({ history_from: from.toISOString() });
      if (cursor) query.set("cursor", cursor);
      return api<Page>(`${path}/publications?${query}`);
    }, null),
    api<ChannelList>(`${path}/channels`),
  ]);
  for (const publication of publications) {
    if (!isFinished(publication)) waited.set(publication.id, organizationId);
  }
  const ids = new Set(publications.map(({ id }) => id));
  const settled = await Promise.all(
    [...waited]
      .filter(([id, owner]) => owner === organizationId && !ids.has(id))
      .map(([id]) => api<Publication>(`${path}/publications/${id}`)),
  );
  return { publications: [...publications, ...settled], list, from };
}

/**
 * The parts for the organizations Auth lists now, each keeping what it showed.
 * Nothing stays of one that is no longer listed, its name included.
 */
export function listed(parts: Part[], organizations: Organization[]): Part[] {
  return organizations.map((organization) => {
    const part = parts.find((part) => part.organization.id === organization.id);
    return { schedule: null, failed: false, seen: 0, ...part, organization };
  });
}

/**
 * The parts after one organization's schedule was answered, per 00018 D2. One
 * that did not load keeps what it last showed.
 */
export function answered(
  parts: Part[],
  id: string,
  request: number,
  answer: Answer<Schedule>,
): Part[] {
  return parts.map((part) => {
    if (part.organization.id !== id || request < part.seen) return part;
    return answer.kind === "answered"
      ? { ...part, schedule: answer.value, failed: false, seen: request }
      : { ...part, failed: true, seen: request };
  });
}

/** The parts after an action changed one publication. */
export function changed(parts: Part[], publication: Publication, request: number): Part[] {
  return parts.map((part) =>
    part.schedule && part.organization.id === publication.organization_id
      ? {
          ...part,
          seen: request,
          schedule: {
            ...part.schedule,
            publications: merged(part.schedule.publications, [publication]),
          },
        }
      : part,
  );
}

/**
 * The parts of one organization, and of one of its profiles. The only
 * organization is always chosen. A choice that is gone narrows nothing.
 */
export function narrowed(
  parts: Part[],
  organizationId: string,
  profileId: string,
): { chosen?: Part; profile?: Profile; shown: Part[]; publications: Publication[] } {
  const chosen =
    parts.length === 1 ? parts[0] : parts.find((part) => part.organization.id === organizationId);
  const profile = chosen?.schedule?.list.profiles.find(({ id }) => id === profileId);
  const shown = chosen ? [chosen] : parts;
  const publications = shown.flatMap((part) => part.schedule?.publications ?? []);
  return {
    chosen,
    profile,
    shown,
    publications: profile
      ? publications.filter(({ channel_id }) => profile.channel_ids.includes(channel_id))
      : publications,
  };
}

/** Unfinished publications, soonest first, and finished ones, latest first, per 00018 D3. */
export function byProgress(publications: Publication[]): {
  unfinished: Publication[];
  finished: Publication[];
} {
  const latestFirst = chronological(publications);
  return {
    unfinished: latestFirst.filter((publication) => !isFinished(publication)).reverse(),
    finished: latestFirst.filter(isFinished),
  };
}

/** Midnight, so many days before a time, in the browser's time zone. */
export function daysBefore(time: Date, days: number): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate() - days);
}
