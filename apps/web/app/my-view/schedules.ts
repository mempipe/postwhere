import type { Answer } from "../api.ts";
import type { ChannelList, Profile } from "../channels.tsx";
import { chronological, isWaiting, type Publication, type Scheduler } from "../publishing.ts";

export interface Organization {
  id: string;
  name: string;
}

/** One organization's part of My view, as API answered for it alone. */
export interface Schedule {
  organization: Organization;
  publications: Publication[];
  list: ChannelList;
  scheduler: Scheduler;
}

/**
 * What to show after a refresh, per 00018 D2. `answers` holds one for each
 * organization Auth lists. One that API does not find is lost access, so
 * nothing about it stays, its name included. `failed` names the others that
 * did not load, which keep what they last showed.
 */
export function combined(
  shown: Schedule[],
  answers: { organization: Organization; answer: Answer<Schedule> }[],
): { schedules: Schedule[]; failed: string[] } {
  const schedules: Schedule[] = [];
  const failed: string[] = [];
  for (const { organization, answer } of answers) {
    if (answer.kind === "answered") schedules.push(answer.value);
    else if (answer.kind === "refused" && answer.status === 404) continue;
    else {
      failed.push(organization.name);
      const last = shown.find((schedule) => schedule.organization.id === organization.id);
      if (last) schedules.push({ ...last, organization });
    }
  }
  return { schedules, failed };
}

/** What can still go out, soonest first, then the rest, latest first, per 00018 D3. */
export function aroundNow(publications: Publication[]): {
  ahead: Publication[];
  earlier: Publication[];
} {
  const latestFirst = chronological(publications);
  return {
    ahead: latestFirst.filter(isWaiting).reverse(),
    earlier: latestFirst.filter((publication) => !isWaiting(publication)),
  };
}

/** The publications of one organization, or one of its profiles. One that is gone narrows nothing. */
export function narrowed(
  schedules: Schedule[],
  organizationId: string,
  profileId: string,
): { chosen?: Schedule; profile?: Profile; publications: Publication[] } {
  const chosen = schedules.find(({ organization }) => organization.id === organizationId);
  const profile = chosen?.list.profiles.find(({ id }) => id === profileId);
  const publications = (chosen ? [chosen] : schedules).flatMap((schedule) => schedule.publications);
  return {
    chosen,
    profile,
    publications: profile
      ? publications.filter(({ channel_id }) => profile.channel_ids.includes(channel_id))
      : publications,
  };
}

export function daysBefore(now: Date, days: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
}
