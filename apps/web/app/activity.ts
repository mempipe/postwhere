import { formatTime, type ManualRecord, type Publication, type Reminder } from "./publishing.ts";

export type Action = "create" | "edit" | "cancel" | "approve" | "retry" | "resolve" | "remove";

/**
 * One action on a publication, on a post recorded by hand, or on one planned to
 * be, per 00010 D9 and 00020 D7. A record that finished a reminder names both.
 */
export interface ActivityEntry {
  id: string;
  publication_id: string | null;
  manual_record_id: string | null;
  reminder_id: string | null;
  action: Action;
  /** A member's user id, or an API key's id. */
  actor_id: string;
  at: string;
  /** Each changed field's value before and after. Null when it had none. */
  changes: Record<string, { from: unknown; to: unknown }>;
}

export interface ActivityPage {
  activity: ActivityEntry[];
  /** The publications the entries name, as they are now. */
  publications: Publication[];
  /** The reminders the entries name, as they are now. */
  reminders: Reminder[];
  next_cursor: string | null;
}

/** What the actor did, in words that follow their name. */
export function describeAction({
  action,
  changes,
  manual_record_id,
  reminder_id,
}: ActivityEntry): string {
  if (manual_record_id) {
    if (action === "remove") return "removed the record of a post published by hand";
    return reminder_id
      ? "recorded a post that was planned to be published by hand"
      : "recorded a post published by hand";
  }
  if (reminder_id && action === "create") return "planned a post to publish by hand";
  if (reminder_id && action === "cancel") return "cancelled a post planned to be published by hand";
  switch (action) {
    case "create":
      return changes.state?.to === "awaiting_approval"
        ? "created this, for a member to approve"
        : "created this";
    case "edit": {
      const changed = detailsOf({ changes })
        .filter(({ label }) => label.startsWith("New "))
        .map(({ label }) => `the ${label.slice("New ".length)}`);
      const what = new Intl.ListFormat("en").format(changed);
      return `changed ${what}${reminder_id ? " of a post to publish by hand" : ""}`;
    }
    case "cancel":
      return changes.state?.from === "awaiting_approval"
        ? "cancelled this before it was approved"
        : "cancelled this";
    case "approve":
      return "approved this";
    case "retry":
      return "set this to be sent again after it failed";
    case "resolve":
      return changes.state?.to === "published"
        ? "said that the post is there"
        : "said that nothing was posted";
    case "remove":
      return "removed this";
  }
}

export interface Detail {
  label: string;
  value: string;
  field: string;
}

// In the order to show them. A state is left out, because the action says it.
const FIELDS: [field: string, name: string, show: (value: never) => string][] = [
  ["network", "network", String],
  ["account", "account", String],
  ["body", "text", String],
  ["planned_at", "time", formatTime],
  ["tolerance_seconds", "allowed delay", (seconds: number) => `${seconds / 60} minutes`],
  ["remote_url", "link", String],
  ["remote_id", "post id", String],
];

/** The values an entry changed: old and new where there were both. */
export function detailsOf({ changes }: Pick<ActivityEntry, "changes">): Detail[] {
  return FIELDS.flatMap(([field, name, show]) => {
    const change = changes[field];
    if (!change) return [];
    const { from, to } = change;
    const detail = (label: string, value: unknown) => ({
      label,
      value: show(value as never),
      field,
    });
    if (from !== null && to !== null)
      return [detail(`Old ${name}`, from), detail(`New ${name}`, to)];
    return [detail(name[0].toUpperCase() + name.slice(1), to ?? from)];
  });
}

/** What a post recorded by hand said, from the entry that made or removed its record. */
export function recordOf({ changes }: Pick<ActivityEntry, "changes">): Omit<ManualRecord, "id"> {
  return Object.fromEntries(
    Object.entries(changes).map(([field, { from, to }]) => [field, to ?? from]),
  ) as unknown as Omit<ManualRecord, "id">;
}

/** Names by user id and API key id, as Auth knows them now. */
export type Names = Map<string, string>;

/** An API key's name with its first characters, because two keys may share a name. */
export function keyName(name: string, start: string | null): string {
  return start ? `${name} (${start}…)` : name;
}

/**
 * Who an id is. An id without a name is shown as it is, to tell two apart. Null
 * names could not be loaded, so nothing more is known about the id.
 */
export function nameOf(id: string, names: Names | null): string {
  if (!names) return id;
  const name = names.get(id);
  if (id.startsWith("key_")) return name ? `The API key ${name}` : `An API key (${id})`;
  return name ?? `Someone not listed under Members (${id})`;
}
