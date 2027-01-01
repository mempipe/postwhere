import type { Artwork } from "../artwork.ts";
import type { Answer, ApiRequest } from "../api.ts";
import type { ChannelList, Profile } from "../channels.tsx";
import {
  approvalTooLate,
  chronological,
  isDue,
  loadAll,
  loadThrough,
  merged,
  type Page,
  type Publication,
  type Reminder,
} from "../publishing.ts";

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
  waited?: Map<string, string>,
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
  if (!waited) return { publications, reminders, list, from };
  for (const publication of publications) {
    if (!isFinished(publication)) waited.set(publication.id, organizationId);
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

/**
 * The parts of one organization, and of one of its profiles. The only
 * organization is always chosen. A choice that is gone narrows nothing. A
 * reminder is in no profile, so none is left out by one, per 00020 D6.
 */
export function narrowed(
  parts: Part[],
  organizationId: string,
  profileId: string,
): {
  chosen?: Part;
  profile?: Profile;
  shown: Part[];
  publications: Publication[];
  reminders: Reminder[];
} {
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
    reminders: shown.flatMap((part) => part.schedule?.reminders ?? []),
  };
}

/**
 * What is unfinished, soonest first, and the finished publications, latest
 * first, per 00018 D3. A reminder is unfinished for as long as it is listed.
 */
export function byProgress(
  publications: Publication[],
  reminders: Reminder[],
): {
  unfinished: (Publication | Reminder)[];
  finished: Publication[];
} {
  const waiting = publications.filter((publication) => !isFinished(publication));
  return {
    unfinished: chronological([...waiting, ...reminders]).reverse(),
    finished: chronological(publications.filter(isFinished)),
  };
}

/** Midnight, so many days before a time, in the browser's time zone. */
export function daysBefore(time: Date, days: number): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate() - days);
}

type Entry = Publication | Reminder;

export function deskItems(unfinished: Entry[], finished: Publication[], now: Date) {
  const approvals = unfinished.filter(
    (item): item is Publication => item.state === "awaiting_approval",
  );
  const attention = [
    ...approvals.filter((item) => !approvalTooLate(item, now)),
    ...unfinished.filter((item) => item.state === "waiting" && isDue(item, now)),
    ...unfinished.filter((item) => item.state === "outcome_unknown"),
    ...finished.filter((item) => item.state === "failed"),
    ...approvals.filter((item) => approvalTooLate(item, now)),
  ];
  const priorities = attention.slice(0, 3);
  const upcoming = unfinished.filter(
    (item) =>
      item.state === "scheduled" ||
      item.state === "preparing" ||
      item.state === "publishing" ||
      (item.state === "waiting" && !isDue(item, now)),
  );
  const recent = priorities.length
    ? []
    : finished.filter((item) => item.state === "published").slice(0, 3);
  return {
    priorities,
    remaining: attention.length - priorities.length,
    recent,
    upcoming: upcoming.slice(0, 3),
  };
}

export function dateGroups(entries: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const day = new Date(entry.planned_at).toDateString();
    const items = groups.get(day);
    if (items) items.push(entry);
    else groups.set(day, [entry]);
  }
  return Array.from(groups, ([day, items]) => ({ day, items }));
}
