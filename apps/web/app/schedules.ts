import type { Artwork } from "./artwork.ts";
import type { Answer, ApiRequest } from "./api.ts";
import type { ChannelList, Profile } from "./channels.tsx";
import {
  loadAll,
  loadThrough,
  merged,
  type Page,
  type Publication,
  type Reminder,
} from "./publishing.ts";

export interface Organization {
  artwork?: Artwork;
  id: string;
  name: string;
}

export interface Schedule {
  publications: Publication[];
  /** Those a person still has to publish by hand. */
  reminders: Reminder[];
  list: ChannelList;
  /** Finished publications planned before this are left out. */
  from: Date;
}

/** What one organization has to do, from requests that named it alone. */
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
 * publication this page has shown unfinished, and of those in one entry with it.
 * One that finished since then stays in view, however old it is, so a person sees
 * what became of it and an open form does not vanish.
 */
export async function loadSchedule(
  api: <T>(path: string, request?: ApiRequest) => Promise<T>,
  organizationId: string,
  from: Date,
  waited: Map<string, string>,
): Promise<Schedule> {
  const path = `/v1/orgs/${organizationId}`;
  const [{ publications }, list, reminders] = await Promise.all([
    loadThrough((cursor) => {
      const query = new URLSearchParams({ history_from: from.toISOString() });
      if (cursor) query.set("cursor", cursor);
      return api<Page>(`${path}/publications?${query}`);
    }, null),
    api<ChannelList>(`${path}/channels`),
    loadAll(async (cursor) => {
      const { reminders: items, next_cursor } = await api<{
        reminders: Reminder[];
        next_cursor: string | null;
      }>(`${path}/reminders${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      return { items, next_cursor };
    }),
  ]);
  for (const publication of publications) {
    // API lists an older finished one only beside unfinished work, per 00028 D3.
    if (!isFinished(publication) || Date.parse(publication.planned_at) < from.getTime()) {
      waited.set(publication.id, organizationId);
    }
  }
  const ids = new Set(publications.map(({ id }) => id));
  const settled = await Promise.all(
    [...waited]
      .filter(([id, owner]) => owner === organizationId && !ids.has(id))
      .map(([id]) => api<Publication>(`${path}/publications/${id}`)),
  );
  return { publications: [...publications, ...settled], reminders, list, from };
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

/** The parts after an action changed one organization's reminders. */
export function remindersChanged(
  parts: Part[],
  organizationId: string,
  update: (reminders: Reminder[]) => Reminder[],
  request: number,
): Part[] {
  return parts.map((part) =>
    part.schedule && part.organization.id === organizationId
      ? {
          ...part,
          seen: request,
          schedule: { ...part.schedule, reminders: update(part.schedule.reminders) },
        }
      : part,
  );
}

/** The parts after a profile changed in one organization. */
export function profilesChanged(
  parts: Part[],
  organizationId: string,
  update: (profiles: Profile[]) => Profile[],
  request: number,
): Part[] {
  return parts.map((part) => {
    if (!part.schedule || part.organization.id !== organizationId) return part;
    const { list } = part.schedule;
    return {
      ...part,
      seen: request,
      schedule: { ...part.schedule, list: { ...list, profiles: update(list.profiles) } },
    };
  });
}

/** Midnight, so many days before a time, in the browser's time zone. */
export function daysBefore(time: Date, days: number): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate() - days);
}
