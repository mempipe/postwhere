import { answer, type ApiRequest } from "./api.ts";

/** A publication's place on the path to a remote post, per 00002 D3 and 00010 D4. */
export type PublicationState =
  | "awaiting_approval"
  | "scheduled"
  | "preparing"
  | "publishing"
  | "published"
  | "failed"
  | "outcome_unknown"
  | "cancelled";

export interface Publication {
  id: string;
  organization_id: string;
  channel_id: string;
  content_id: string;
  body: string;
  state: PublicationState;
  planned_at: string;
  tolerance_seconds: number;
  deadline: string;
  remote_id: string | null;
  remote_url: string | null;
  /** Its content's, per 00021 D1. */
  tags: string[];
  /** Differs after every edit and every change of state, per 00024 D2. */
  revision: number;
}

/** One page of the publication list, newest first, per 00002 D14. */
export interface Page {
  publications: Publication[];
  next_cursor: string | null;
}

export interface PublicationAttempt {
  id: string;
  publication_id: string;
  result: "published" | "failed" | "outcome_unknown" | "cancelled" | null;
  reason: string | null;
  started_at: string;
  ended_at: string | null;
}

/**
 * New publications of one text, per 00023 D1. A publication without its own
 * `body` copies the shared one. Leaving out `planned_at` publishes now, by
 * API's clock. A reminder follows the same rules, and a person publishes it.
 */
export interface PublicationRequest {
  body: string;
  publications: { channel_id: string; body?: string; planned_at?: string }[];
  reminders?: { network: string; account: string; body?: string; planned_at?: string }[];
  /** Left out, a draft it publishes keeps its own. */
  tags?: string[];
  /** The draft it publishes, at the revision shown, per 00017 D4. */
  draft?: { content_id: string; expected_revision: number };
}

/** How API answered a create request, with `unconfirmed` as in `answer`. */
export type Sent =
  | { kind: "created"; publications: Publication[]; reminders: Reminder[] }
  | { kind: "refused"; status: number; code: string }
  | { kind: "unconfirmed"; reason: string };

/** 16 random bytes in base64url, the 128 bits 00002 D5 asks for. */
export function newIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Sends new publications, keeping each one's `Idempotency-Key` until API says
 * whether it took effect. A submission whose outcome is unconfirmed is sent
 * again with its key and its first request, so API answers with the
 * publication it may already have created, per 00011 D1.
 */
export class Submitter {
  #send: (key: string, request: PublicationRequest) => Promise<Sent>;
  #pending: { key: string; request: PublicationRequest; sent: boolean } | null = null;
  #sending = false;

  constructor(send: (key: string, request: PublicationRequest) => Promise<Sent>) {
    this.#send = send;
  }

  /** The request whose outcome API has not confirmed, if any. */
  get unconfirmed(): PublicationRequest | null {
    return this.#sending ? null : (this.#pending?.request ?? null);
  }

  /** Answers null, and sends nothing, while an earlier submission is unanswered. */
  async submit(request: PublicationRequest): Promise<Sent | null> {
    if (this.#sending) return null;
    this.#pending ??= { key: newIdempotencyKey(), request, sent: false };
    const pending = this.#pending;
    this.#sending = true;
    try {
      const sent = await this.#send(pending.key, pending.request);
      // A refusal says only that this request did nothing. After an earlier
      // send went unanswered, that one may still have created the publication.
      if (sent.kind === "created" || (sent.kind === "refused" && !pending.sent)) {
        this.#pending = null;
      }
      return sent;
    } finally {
      pending.sent = true;
      this.#sending = false;
    }
  }

  /** Forgets an unconfirmed submission, so the next one is a new request. */
  discard() {
    if (!this.#sending) this.#pending = null;
  }
}

/**
 * The channels a draft can use, those to show, and those it goes to, per 00023
 * D3. Until the operator picks, the only channel there is stands picked. A
 * picked channel stays, even once it cannot be used, so none is added or
 * dropped without the operator.
 */
export function draftChannels<T extends { id: string; status: string }>(
  channels: T[],
  profile: { channel_ids: string[] } | undefined,
  picked: Draft["picked"],
): { usable: T[]; shown: T[]; targets: T[] } {
  const usable = channelsIn(channels, profile).filter(({ status }) => status === "active");
  const shown = channels.filter(
    (channel) => usable.includes(channel) || picked?.includes(channel.id),
  );
  const targets = picked
    ? shown.filter(({ id }) => picked.includes(id))
    : usable.length === 1
      ? usable
      : [];
  return { usable, shown, targets };
}

/** The channels a profile groups, or every channel when none is chosen. */
export function channelsIn<T extends { id: string }>(
  channels: T[],
  profile: { channel_ids: string[] } | undefined,
): T[] {
  return profile ? channels.filter(({ id }) => profile.channel_ids.includes(id)) : channels;
}

/**
 * The profiles after API answered a change to one of them, by name as API lists
 * them, then by id. A deleted profile has no `saved`.
 */
export function withProfile<T extends { id: string; name: string }>(
  profiles: T[],
  id: string,
  saved: T | undefined,
): T[] {
  const others = profiles.filter((profile) => profile.id !== id);
  if (!saved) return others;
  return [...others, saved].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}

/** When to publish. `local` is a `datetime-local` value, read only for "later". */
export interface Timing {
  when: "now" | "later";
  local: string;
  /**
   * The saved time that `local` shows, until the operator changes it. A clock
   * can repeat an hour, so `local` alone may read back as another time.
   */
  exact?: string;
}

/** Somewhere a person publishes by hand, per 00020 D2. Either name may be blank. */
export interface Place {
  /** Tells a draft's places apart. API never sees it. */
  id: string;
  network: string;
  account: string;
}

/**
 * What the composer holds. A channel or place follows the shared text and time
 * until it has its own, kept by its id, per 00023 D4.
 */
export interface Draft {
  /** Null until the operator picks a channel or starts writing. */
  picked: string[] | null;
  body: string;
  timing: Timing;
  bodies: Record<string, string>;
  timings: Record<string, Timing>;
  /** Whether the places are ticked. They stay typed in while they are not. */
  byHand: boolean;
  places: Place[];
  tags: Tagging;
}

/** Tags being chosen, with what is typed and not added yet. */
export interface Tagging {
  names: string[];
  typed: string;
}

/**
 * The tags chosen. One that is typed and not added yet counts too. API settles
 * two that differ only in case, per 00021 D1.
 */
export function tagsOf({ names, typed }: Tagging): string[] {
  return typed
    .split(",")
    .map((name) => name.trim())
    .reduce((tags, name) => (name && !tags.includes(name) ? [...tags, name] : tags), names);
}

/** What to change so that content tagged `before` has the chosen tags. Null for nothing. */
export function tagChange(
  before: string[],
  tagging: Tagging,
): { add: string[]; remove: string[] } | null {
  const after = tagsOf(tagging);
  const add = after.filter((tag) => !before.includes(tag));
  const remove = before.filter((tag) => !after.includes(tag));
  return add.length || remove.length ? { add, remove } : null;
}

/** The items after one content's tags changed. Every item made from it shows them. */
export function retagged<T extends { content_id: string; tags: string[] }>(
  items: T[],
  contentId: string,
  tags: string[],
): T[] {
  return items.map((item) => (item.content_id === contentId ? { ...item, tags } : item));
}

/** The places the draft goes to. */
export function placesOf({ byHand, places }: Pick<Draft, "byHand" | "places">): Place[] {
  return byHand ? places : [];
}

export function withPlace(places: Place[]): Place[] {
  const last = Math.max(0, ...places.map(({ id }) => Number(id.slice("place-".length))));
  return [...places, { id: `place-${last + 1}`, network: "", account: "" }];
}

export function placeName({ network, account }: Pick<Place, "network" | "account">): string {
  return [account.trim(), network.trim()].filter(Boolean).join(" on ") || "By hand";
}

/** A time planned for a draft. Null under "later" until one is chosen. */
export interface SavedTiming {
  when: Timing["when"];
  planned_at: string | null;
}

/**
 * What a draft holds. A null `body` or `timing` follows the shared one. A
 * channel not `chosen` only keeps what was written for it, per 00017 D3.
 */
export interface DraftRequest {
  body: string;
  timing: SavedTiming;
  channels: {
    channel_id: string;
    chosen: boolean;
    body: string | null;
    timing: SavedTiming | null;
  }[];
  reminders: {
    network: string;
    account: string;
    body: string | null;
    timing: SavedTiming | null;
  }[];
  tags: string[];
}

/** Content that nothing was made from yet, and what is planned for it. */
export interface SavedDraft extends DraftRequest {
  content_id: string;
  /** Differs after every save, per 00017 D4. */
  revision: number;
}

/**
 * The request that saves a draft for the channels, or why it cannot be saved.
 * A time may be missing or have passed: only publishing needs one ahead.
 */
export function draftRequest(
  draft: Draft,
  channels: { id: string; name: string }[],
): { request: DraftRequest } | { problem: string } {
  if (!draft.body.trim()) return { problem: "Write some text to save." };
  const shared = savedTiming(draft.timing);
  if ("problem" in shared) return shared;
  const saved: DraftRequest["channels"] = [];
  for (const { id, name } of channels) {
    const own = savedOwn(draft, id, name);
    if ("problem" in own) return own;
    saved.push({ channel_id: id, chosen: true, ...own });
  }
  const reminders: DraftRequest["reminders"] = [];
  for (const place of placesOf(draft)) {
    const own = savedOwn(draft, place.id, placeName(place));
    if ("problem" in own) return own;
    reminders.push({ network: place.network, account: place.account, ...own });
  }
  // What is left out is not on screen, so nothing about it stops the save.
  const known = new Set([...channels, ...draft.places].map(({ id }) => id));
  for (const id of new Set([...Object.keys(draft.bodies), ...Object.keys(draft.timings)])) {
    if (known.has(id)) continue;
    const body = draft.bodies[id]?.trim() ? draft.bodies[id] : null;
    const own = draft.timings[id] ? savedTiming(draft.timings[id]) : null;
    const timing = own && "problem" in own ? null : own;
    if (body !== null || timing) saved.push({ channel_id: id, chosen: false, body, timing });
  }
  const tags = tagsOf(draft.tags);
  return { request: { body: draft.body, timing: shared, channels: saved, reminders, tags } };
}

/** What a channel or place has of its own, or why it cannot be saved. */
function savedOwn(
  { bodies, timings }: Draft,
  id: string,
  name: string,
): { body: string | null; timing: SavedTiming | null } | { problem: string } {
  const body = bodies[id] ?? null;
  if (body !== null && !body.trim()) {
    return { problem: `${name}: Write some text, or use the shared text.` };
  }
  const timing = timings[id] ? savedTiming(timings[id]) : null;
  if (timing && "problem" in timing) return { problem: `${name}: ${timing.problem}` };
  return { body, timing };
}

function savedTiming({ when, local, exact }: Timing): SavedTiming | { problem: string } {
  if (when === "now" || !local) return { when, planned_at: null };
  if (exact) return { when, planned_at: exact };
  const read = readLocal(local);
  return "problem" in read ? read : { when, planned_at: read.time.toISOString() };
}

/** A saved draft as the composer holds it. */
export function openDraft({ body, timing, channels, reminders, tags }: DraftRequest): Draft {
  const local = ({ when, planned_at }: SavedTiming): Timing =>
    planned_at ? { when, local: localTime(planned_at), exact: planned_at } : { when, local: "" };
  const bodies: Draft["bodies"] = {};
  const timings: Draft["timings"] = {};
  for (const channel of channels) {
    if (channel.body !== null) bodies[channel.channel_id] = channel.body;
    if (channel.timing) timings[channel.channel_id] = local(channel.timing);
  }
  let places: Place[] = [];
  for (const { network, account, ...own } of reminders) {
    places = withPlace(places);
    const place = places[places.length - 1];
    Object.assign(place, { network, account });
    if (own.body !== null) bodies[place.id] = own.body;
    if (own.timing) timings[place.id] = local(own.timing);
  }
  return {
    picked: channels.filter(({ chosen }) => chosen).map(({ channel_id }) => channel_id),
    body,
    timing: local(timing),
    bodies,
    timings,
    byHand: places.length > 0,
    places,
    tags: { names: tags, typed: "" },
  };
}

/** Where and when a saved draft is meant to go, in one line. */
export function describeDraft(
  { timing, channels, reminders }: DraftRequest,
  names: string[],
): string {
  const chosen = [...channels.filter((channel) => channel.chosen), ...reminders];
  const timings = chosen.length ? chosen.map((channel) => channel.timing ?? timing) : [timing];
  const times = new Set(
    timings.map(({ when, planned_at }) => {
      if (when === "now") return "";
      return planned_at ? `planned for ${formatTime(planned_at)}` : "time not chosen yet";
    }),
  );
  const time = times.size > 1 ? "each at its own time" : [...times][0];
  const by = reminders.map((place) => {
    const name = placeName(place);
    return name === "By hand" ? name : `${name} by hand`;
  });
  return [[...names, ...by].join(", ") || "No channel chosen yet", time]
    .filter(Boolean)
    .join(" · ");
}

/** Every page of a list, in API's order. None is left out, so a missing draft was published. */
export async function loadAll<T>(
  fetchPage: (cursor: string | null) => Promise<{ items: T[]; next_cursor: string | null }>,
): Promise<T[]> {
  const loaded: T[] = [];
  let cursor: string | null = null;
  do {
    const page = await fetchPage(cursor);
    loaded.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return loaded;
}

/** A post a person plans to publish outside Postwhere, per 00020 D1. */
export interface Reminder {
  id: string;
  organization_id: string;
  content_id: string;
  network: string;
  account: string;
  body: string;
  planned_at: string;
  state: "waiting" | "done" | "cancelled";
  tags: string[];
  /** Differs after every change. */
  revision: number;
}

export function isDue({ planned_at }: Pick<Reminder, "planned_at">, now: Date): boolean {
  return Date.parse(planned_at) <= now.getTime();
}

/** What the change form of a reminder holds: only the fields the member touched. */
export interface ReminderEdit {
  network?: string;
  account?: string;
  body?: string;
  local?: string;
}

/** The change to a reminder, or why it cannot be saved. Null when nothing was touched. */
export function reminderEdit(
  { network, account, ...rest }: ReminderEdit,
  now: Date,
):
  | { edit: { network?: string; account?: string; body?: string; planned_at?: string } | null }
  | { problem: string } {
  const missing = missingName({ network, account });
  if (missing) return { problem: missing };
  const read = editRequest(rest, now);
  if ("problem" in read) return read;
  const edit = {
    ...(network !== undefined && { network }),
    ...(account !== undefined && { account }),
    ...read.edit,
  };
  return { edit: Object.keys(edit).length ? edit : null };
}

/** What to say about a blank name. One that is not given is not asked for. */
function missingName({ network, account }: Partial<Place>): string | null {
  if (network !== undefined && !network.trim()) {
    return "Say which network you will publish on by hand.";
  }
  if (account !== undefined && !account.trim()) {
    return "Say which account you will publish from by hand.";
  }
  return null;
}

/** A member's report of a post made outside Postwhere, per 00019 D1. */
export interface ManualRecord {
  id: string;
  content_id: string;
  network: string;
  account: string;
  body: string;
  published_at: string;
  remote_url: string;
  /** The reporter's user id. */
  reported_by: string;
  tags: string[];
}

/** What the record form holds. `local` is a `datetime-local` value. */
export interface RecordDraft {
  network: string;
  account: string;
  body: string;
  local: string;
  link: string;
  /** Left out for a reminder's post, which has the reminder's tags. */
  tags?: Tagging;
}

/** The request that records a post, or why it cannot be recorded. */
export function recordRequest(
  { network, account, body, local, link, tags }: RecordDraft,
  now: Date,
):
  | {
      request: Omit<ManualRecord, "id" | "content_id" | "reported_by" | "tags"> & {
        tags?: string[];
      };
    }
  | { problem: string } {
  if (!network.trim()) return { problem: "Say which network the post is on." };
  if (!account.trim()) return { problem: "Say which account posted it." };
  if (!body.trim()) return { problem: "Write what was published." };
  const read = readLocal(local);
  if ("problem" in read) return { problem: "Choose when the post went live." };
  if (read.time > now) {
    return { problem: "That time has not come yet. Record a post once it is live." };
  }
  const address = postAddress(link);
  if ("problem" in address) return address;
  return {
    request: {
      network,
      account,
      body,
      published_at: read.time.toISOString(),
      remote_url: address.url,
      ...(tags && { tags: tagsOf(tags) }),
    },
  };
}

/**
 * The request that publishes a draft to the channels, and plans what a person
 * publishes by hand, or why it cannot be sent.
 */
export function publicationRequest(
  draft: Draft,
  channels: { id: string; name: string }[],
  now: Date,
): { request: PublicationRequest } | { problem: string } {
  const places = placesOf(draft);
  if (!channels.length && !places.length) {
    return { problem: "Choose at least one channel, or tick “By hand”." };
  }
  if (!draft.body.trim()) return { problem: "Write some text to publish." };
  const publications: PublicationRequest["publications"] = [];
  for (const { id, name } of channels) {
    const sent = sentTo(draft, id, name, now);
    if ("problem" in sent) return sent;
    publications.push({ channel_id: id, ...sent });
  }
  const reminders: NonNullable<PublicationRequest["reminders"]> = [];
  for (const place of places) {
    const missing = missingName(place);
    if (missing) return { problem: missing };
    const sent = sentTo(draft, place.id, placeName(place), now);
    if ("problem" in sent) return sent;
    reminders.push({ network: place.network, account: place.account, ...sent });
  }
  return {
    request: {
      body: draft.body,
      publications,
      ...(reminders.length && { reminders }),
      tags: tagsOf(draft.tags),
    },
  };
}

/** The text and time a channel or place is sent with, or why it cannot be. */
function sentTo(
  { bodies, timings, timing }: Draft,
  id: string,
  name: string,
  now: Date,
): { body?: string; planned_at?: string } | { problem: string } {
  const body = bodies[id];
  if (body !== undefined && !body.trim()) {
    return { problem: `${name}: Write some text to publish.` };
  }
  const own = timings[id];
  const { when, local, exact } = own ?? timing;
  const time = when === "later" ? plannedAt(local, now, exact) : null;
  if (time && "problem" in time) {
    return { problem: own ? `${name}: ${time.problem}` : time.problem };
  }
  return { ...(body !== undefined && { body }), ...(time && { planned_at: time.plannedAt }) };
}

export function submitLabel(
  { timing, timings: own }: Pick<Draft, "timing" | "timings">,
  channels: { id: string }[],
  places: Place[] = [],
): string {
  if (places.length) {
    const plan = places.length > 1 ? `${places.length} reminders` : "reminder";
    if (!channels.length) return `Add ${plan}`;
    return `${submitLabel({ timing, timings: own }, channels)}, and add ${plan}`;
  }
  const timings = channels.length ? channels.map(({ id }) => own[id] ?? timing) : [timing];
  if (timings.every(({ when }) => when === "now")) return "Publish now";
  return timings.some(({ when }) => when === "now") ? "Publish and schedule" : "Schedule";
}

/** Creates publications in one organization, through `useApi` or `callApi`. */
export function sendCreate(
  api: <T>(path: string, request?: ApiRequest) => Promise<T>,
  organizationId: string,
) {
  return async (key: string, request: PublicationRequest): Promise<Sent> => {
    const sent = await answer(() =>
      api<{ publications: Publication[]; reminders: Reminder[] }>(
        `/v1/orgs/${organizationId}/publications/batch`,
        {
          method: "POST",
          body: request,
          headers: { "idempotency-key": key },
        },
      ),
    );
    return sent.kind === "answered" ? { kind: "created", ...sent.value } : sent;
  };
}

const LOCAL_TIME = /^(\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/;

/**
 * Reads a `datetime-local` value in the browser's time zone, per 00011 D2.
 * Answers the time in UTC, or why it cannot be scheduled. `exact` is as in
 * `Timing`.
 */
export function plannedAt(
  local: string,
  now: Date,
  exact?: string,
): { plannedAt: string } | { problem: string } {
  const read = exact ? { time: new Date(exact) } : readLocal(local);
  if ("problem" in read) return read;
  if (read.time <= now) {
    return { problem: "That time has passed. Choose a later time, or publish now." };
  }
  return { plannedAt: read.time.toISOString() };
}

function readLocal(local: string): { time: Date } | { problem: string } {
  const parts = LOCAL_TIME.exec(local);
  if (!parts) return { problem: "Choose a date and time to publish." };
  const [year, month, day, hour, minute, second] = parts.slice(1).map((part) => Number(part ?? 0));
  if (year > 9999) return { problem: "Choose a year up to 9999." };
  // The Date constructor reads its fields in the local zone. A time the clock
  // skips moves forward, and one it repeats takes its first occurrence.
  const time = new Date(year, month - 1, day, hour, minute, second);
  if (Number.isNaN(time.getTime())) return { problem: "Choose a date and time to publish." };
  return { time };
}

/** A stored time as a `datetime-local` value, in the browser's time zone. */
export function localTime(iso: string): string {
  const time = new Date(iso);
  const two = (part: number) => String(part).padStart(2, "0");
  const date = [
    String(time.getFullYear()).padStart(4, "0"),
    two(time.getMonth() + 1),
    two(time.getDate()),
  ].join("-");
  return `${date}T${two(time.getHours())}:${two(time.getMinutes())}`;
}

/** How a member can put a publication right in its state, per 00024 D2 and D3. */
export type Fix = "change" | "retry" | "settle";

export function fixFor(state: PublicationState): Fix | null {
  switch (state) {
    case "awaiting_approval":
    case "scheduled":
      return "change";
    case "failed":
      return "retry";
    case "outcome_unknown":
      return "settle";
    default:
      return null;
  }
}

/**
 * What to change in a publication, or why it cannot be saved. It holds only
 * the fields the member touched: the time field drops seconds, and a clock can
 * repeat an hour, so an untouched time may not read back as the stored one.
 * Null when they touched nothing.
 */
export function editRequest(
  { body, local }: { body?: string; local?: string },
  now: Date,
): { edit: { body?: string; planned_at?: string } | null } | { problem: string } {
  if (body !== undefined && !body.trim()) return { problem: "Write some text to publish." };
  const time = local === undefined ? null : plannedAt(local, now);
  if (time && "problem" in time) return time;
  const edit = {
    ...(body !== undefined && { body }),
    ...(time && { planned_at: time.plannedAt }),
  };
  return { edit: Object.keys(edit).length ? edit : null };
}

/** When a failed publication goes out again. Without a time, API uses its own clock. */
export function retryRequest(
  { when, local }: Timing,
  now: Date,
): { retry: { planned_at?: string } } | { problem: string } {
  if (when === "now") return { retry: {} };
  const time = plannedAt(local, now);
  return "problem" in time ? time : { retry: { planned_at: time.plannedAt } };
}

/** The address of a post a member found, under API's rules for it. */
export function postAddress(text: string): { url: string } | { problem: string } {
  const url = URL.parse(text.trim());
  return url && ["http:", "https:"].includes(url.protocol)
    ? { url: url.href }
    : { problem: "Paste the post's whole link, starting with https://." };
}

const TIME = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

export function formatTime(iso: string): string {
  return TIME.format(new Date(iso));
}

export interface Scheduler {
  last_completed_at: string | null;
  stalled: boolean;
}

/** What to tell the operator when the scheduler has stalled, per 00003 D20. */
export function schedulerWarning(scheduler: Scheduler): string | null {
  if (!scheduler.stalled) return null;
  const since = scheduler.last_completed_at
    ? `since ${formatTime(scheduler.last_completed_at)}`
    : "yet";
  return `Postwhere's scheduler has not finished a check for due work ${since}. Scheduled publications may not go out. Check that Worker and Restate are running, and look in Worker's logs for "a poller tick failed".`;
}

/**
 * Whether it can still go out. One awaiting approval changes only when a
 * person acts, but a list refreshes for it too, so an agent's new publications
 * appear and the late-approval warning stays current.
 */
export function canStillGoOut({ state }: Publication): boolean {
  return ["awaiting_approval", "scheduled", "preparing", "publishing"].includes(state);
}

/**
 * Latest time first, per 00011 D3: the planned one, or when a recorded post
 * went live. Of two at one time, the newer.
 */
export function chronological<T extends Publication | ManualRecord | Reminder>(entries: T[]): T[] {
  const time = (entry: T) =>
    Date.parse("published_at" in entry ? entry.published_at : entry.planned_at);
  return entries.toSorted((a, b) => time(b) - time(a) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

/**
 * Loads the list from its newest page down to the page that ended at `older`,
 * the cursor after the oldest page shown, per 00011 D4. Undefined loads only
 * the first page, and null loads every page. Answers the cursor after the
 * last page loaded.
 */
export async function loadThrough(
  fetchPage: (cursor: string | null) => Promise<Page>,
  older: string | null | undefined,
): Promise<{ publications: Publication[]; older: string | null }> {
  let page = await fetchPage(null);
  const publications = [...page.publications];
  // Ids sort in creation order, as API's cursor compares them.
  while (page.next_cursor && older !== undefined && (older === null || page.next_cursor > older)) {
    page = await fetchPage(page.next_cursor);
    publications.push(...page.publications);
  }
  return { publications, older: page.next_cursor };
}

/** A fresh page replaces what was loaded under the same ids. */
export function merged(loaded: Publication[], fresh: Publication[]): Publication[] {
  const ids = new Set(fresh.map((publication) => publication.id));
  return [...fresh, ...loaded.filter((publication) => !ids.has(publication.id))];
}

export const TOO_LATE =
  "Its time has passed, so it can no longer be approved. Change its time first, or cancel it.";

/** Worker fails a publication approved at or after its deadline, per 00003 D1. */
export function approvalTooLate(publication: Publication, now: Date): boolean {
  return Date.parse(publication.deadline) <= now.getTime();
}

export function nextApprovalDeadline(publications: Publication[], now: Date) {
  let next: number | undefined;
  for (const publication of publications) {
    if (publication.state !== "awaiting_approval") continue;
    const deadline = Date.parse(publication.deadline);
    if (deadline > now.getTime() && (next === undefined || deadline < next)) next = deadline;
  }
  return next;
}

export interface StateView {
  label: string;
  tone: "waiting" | "working" | "published" | "failed" | "unknown" | "cancelled";
  detail?: string;
  cancellable: boolean;
  approvable: boolean;
}

/**
 * What a state means to the operator, and whether they may cancel or approve
 * it, per 00002 D3 and 00010 D4.
 */
export function describeState(
  publication: Publication,
  now: Date,
  account = "the channel's account",
): StateView {
  if (publication.state === "awaiting_approval" && approvalTooLate(publication, now)) {
    return {
      label: "Expired",
      tone: "failed",
      detail: TOO_LATE,
      cancellable: true,
      approvable: false,
    };
  }
  return {
    ...describe(publication, now, account),
    approvable: publication.state === "awaiting_approval",
  };
}

function describe(
  publication: Publication,
  now: Date,
  account: string,
): Omit<StateView, "approvable"> {
  switch (publication.state) {
    case "awaiting_approval":
      return {
        label: "Awaiting approval",
        tone: "waiting",
        detail:
          Date.parse(publication.planned_at) <= now.getTime()
            ? `An API key created this. Its time has passed. Approved now, it goes out if it starts by ${formatTime(publication.deadline)}.`
            : "An API key created this. It goes out at its time only after you approve it.",
        cancellable: true,
      };
    case "scheduled":
      return {
        label: "Scheduled",
        tone: "waiting",
        detail:
          Date.parse(publication.planned_at) <= now.getTime()
            ? `Waiting to start. If it has not started by ${formatTime(publication.deadline)}, it fails.`
            : undefined,
        cancellable: true,
      };
    case "preparing":
      return {
        label: "Preparing",
        tone: "working",
        detail: "Getting ready to send. It can still be cancelled.",
        cancellable: true,
      };
    case "publishing":
      return {
        label: "Publishing",
        tone: "working",
        detail: `Being sent to ${account}. It can no longer be cancelled.`,
        cancellable: false,
      };
    case "published":
      return { label: "Published", tone: "published", cancellable: false };
    case "failed":
      return { label: "Failed", tone: "failed", detail: "Not posted.", cancellable: false };
    case "outcome_unknown":
      return {
        label: "Outcome unknown",
        tone: "unknown",
        detail: `The post may be on ${account}. Postwhere will not send it again on its own. Check that account, then say here what you found.`,
        cancellable: false,
      };
    case "cancelled":
      return { label: "Cancelled", tone: "cancelled", detail: "Not posted.", cancellable: false };
  }
}

const REFUSED: Record<string, string> = {
  unauthorized: "Your session has ended. Sign in again.",
  not_found: "Postwhere could not find it in this organization. Reload the page.",
  invalid_body:
    "Postwhere refused the text or the time. Write some text, and choose a time no later than the year 9999.",
  channel_not_found:
    "A chosen channel is no longer in this organization, so nothing was created. Reload the page.",
  state_conflict: "It changed before that could be done. The list shows it as it is now.",
};

/** What to tell the operator about a request API refused or did not confirm. */
export function problemOf(sent: Exclude<Sent, { kind: "created" }>): string {
  if (sent.kind === "unconfirmed") return `Postwhere did not confirm the request: ${sent.reason}`;
  return REFUSED[sent.code] ?? `Postwhere refused the request (${sent.code}, ${sent.status}).`;
}
