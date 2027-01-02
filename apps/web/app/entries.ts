import type { Profile } from "./channels.tsx";
import {
  approvalTooLate,
  describeState,
  isDue,
  type ManualRecord,
  type Publication,
  type Reminder,
} from "./publishing.ts";
import { daysBefore, type Organization, type Part } from "./schedules.ts";

/** What one place got: a channel, or an account somebody posts to by hand. */
export type Item = Publication | Reminder | ManualRecord;

/** The same text, for the same time, from one piece of writing, per 00028 D3. */
export interface Entry {
  /** Its first item's id. */
  id: string;
  content_id: string;
  body: string;
  at: string;
  tags: string[];
  items: Item[];
}

export function isRecord(item: Item): item is ManualRecord {
  return "published_at" in item;
}

export function isReminder(item: Item): item is Reminder {
  return "network" in item && !isRecord(item);
}

export function isPublication(item: Item): item is Publication {
  return "channel_id" in item;
}

export function entriesOf(items: Item[]): Entry[] {
  const groups = new Map<string, Item[]>();
  for (const item of items.toSorted((a, b) => (a.id < b.id ? -1 : 1))) {
    const key = isRecord(item)
      ? item.id
      : JSON.stringify([item.content_id, Date.parse(item.planned_at), item.body]);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return Array.from(groups.values(), (items) => {
    const [first] = items;
    const { id, content_id, body, tags } = first;
    const at = isRecord(first) ? first.published_at : first.planned_at;
    return { id, content_id, body, at, tags, items };
  });
}

/** The entry that holds an item, which a change to the item can move to another. */
export function entryOf(entries: Entry[], itemId: string): Entry | undefined {
  return entries.find(({ items }) => items.some(({ id }) => id === itemId));
}

/** What an item can ask of a person, the most pressing first, per 00025 D5. */
const ASKS = ["approve", "publish", "check", "retry", "expired"] as const;
export type Ask = (typeof ASKS)[number];

function askOfItem(item: Item, now: Date): Ask | null {
  if (isRecord(item)) return null;
  if (isReminder(item)) return isDue(item, now) ? "publish" : null;
  switch (item.state) {
    case "awaiting_approval":
      return approvalTooLate(item, now) ? "expired" : "approve";
    case "outcome_unknown":
      return "check";
    case "failed":
      // Nobody can dismiss a failure, so an old one stops asking, per 00028 D4.
      return Date.parse(item.planned_at) >= daysBefore(now, 7).getTime() ? "retry" : null;
    default:
      return null;
  }
}

export function needsPerson(item: Item, now: Date): boolean {
  return askOfItem(item, now) !== null;
}

/** The most pressing thing an entry asks, and the item that asks it. */
export function askOf({ items }: Entry, now: Date): { ask: Ask; item: Item } | null {
  const asked = items.flatMap((item) => {
    const ask = askOfItem(item, now);
    return ask ? [{ ask, item }] : [];
  });
  return asked.toSorted((a, b) => ASKS.indexOf(a.ask) - ASKS.indexOf(b.ask))[0] ?? null;
}

/** An item's state in a few words, as every list and card shows it. */
export function statusOf(item: Item, now: Date): { label: string; tone: string } {
  if (isRecord(item)) return { label: "Reported by hand", tone: "reported" };
  if (isReminder(item)) {
    return isDue(item, now)
      ? { label: "Due: publish by hand", tone: "unknown" }
      : { label: "Publish by hand", tone: "reported" };
  }
  const { label, tone } = describeState(item, now);
  return { label, tone };
}

/** How an entry stands, across its channels. */
export function summaryOf(entry: Entry, now: Date): string {
  const labels = entry.items.map((item) => statusOf(item, now).label);
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  if (counts.size === 1) return labels[0];
  const needs = entry.items.filter((item) => needsPerson(item, now));
  const calm = new Map<string, number>();
  for (const item of entry.items) {
    if (needs.includes(item)) continue;
    const label = statusOf(item, now).label.toLowerCase();
    calm.set(label, (calm.get(label) ?? 0) + 1);
  }
  return [
    ...(needs.length ? [`${needs.length} ${needs.length === 1 ? "needs" : "need"} you`] : []),
    ...Array.from(calm, ([label, count]) => `${count} ${label}`),
  ].join(", ");
}

function canStillChange(item: Item): boolean {
  if (isRecord(item)) return false;
  return isReminder(item) || !["published", "failed", "cancelled"].includes(item.state);
}

export interface Arranged {
  /** Soonest first, so the longest overdue is at the top. */
  needs: Entry[];
  /** Soonest first. */
  waiting: Entry[];
  /** Latest first. */
  finished: Entry[];
}

/** One channel that needs a person, or can still go out, decides for its entry. */
export function arranged(entries: Entry[], now: Date): Arranged {
  const time = ({ at }: Entry) => Date.parse(at);
  const soonest = entries.toSorted((a, b) => time(a) - time(b) || (a.id < b.id ? -1 : 1));
  const needs = soonest.filter(({ items }) => items.some((item) => needsPerson(item, now)));
  const rest = soonest.filter((entry) => !needs.includes(entry));
  return {
    needs,
    waiting: rest.filter(({ items }) => items.some(canStillChange)),
    finished: rest.filter(({ items }) => !items.some(canStillChange)).reverse(),
  };
}

/** A reminder or a record has no channel, so no profile leaves it out, per 00020 D6. */
export function inProfile({ items }: Entry, profile: Profile | undefined): boolean {
  return (
    !profile ||
    items.some((item) => !isPublication(item) || profile.channel_ids.includes(item.channel_id))
  );
}

export function tagged({ tags }: { tags: string[] }, tag: string): boolean {
  return !tag || tags.includes(tag);
}

export function forToday({ needs, waiting, finished }: Arranged, now: Date) {
  const pressing = (entry: Entry) => ASKS.indexOf(askOf(entry, now)!.ask);
  const priorities = needs.toSorted((a, b) => pressing(a) - pressing(b)).slice(0, 3);
  return {
    priorities,
    remaining: needs.length - priorities.length,
    recent: needs.length
      ? []
      : finished
          .filter(({ items }) =>
            items.some((item) => isPublication(item) && item.state === "published"),
          )
          .slice(0, 3),
    upcoming: waiting.slice(0, 3),
  };
}

export function byDay(entries: Entry[]): { day: string; entries: Entry[] }[] {
  const days = new Map<string, Entry[]>();
  for (const entry of entries) {
    const day = new Date(entry.at).toDateString();
    const group = days.get(day);
    if (group) group.push(entry);
    else days.set(day, [entry]);
  }
  return Array.from(days, ([day, entries]) => ({ day, entries }));
}

export interface Elsewhere {
  organization: Organization;
  /** The entries there that need a person. Null until they first load. */
  count: number | null;
  /** The last check failed, so the count may be wrong. */
  unchecked: boolean;
}

/** What the person's other organizations ask of them. */
export function elsewhere(parts: Part[], organizationId: string, now: Date): Elsewhere[] {
  return parts
    .filter(({ organization }) => organization.id !== organizationId)
    .map(({ organization, schedule, failed }) => ({
      organization,
      count: schedule
        ? arranged(entriesOf([...schedule.publications, ...schedule.reminders]), now).needs.length
        : null,
      unchecked: failed,
    }));
}

/** One line on the person's other organizations. Null when none needs a word. */
export function elsewhereLabel(found: Elsewhere[]): string | null {
  const needing = found.filter(({ count }) => count);
  const total = needing.reduce((sum, { count }) => sum + (count ?? 0), 0);
  const unchecked = found.filter((other) => other.unchecked);
  const where = (some: Elsewhere[]) =>
    some.length === 1 ? some[0].organization.name : `${some.length} organizations`;
  return (
    [
      needing.length && `${total} in ${where(needing)}`,
      unchecked.length && `${where(unchecked)} not checked`,
    ]
      .filter(Boolean)
      .join(" · ") || null
  );
}
