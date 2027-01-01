import {
  newIdempotencyKey,
  type Draft,
  type Publication,
  type PublicationRequest,
  type SavedDraft,
  type Sent,
} from "./publishing.ts";

export const BLANK: Draft = {
  picked: null,
  body: "",
  timing: { when: "now", local: "" },
  bodies: {},
  timings: {},
  byHand: false,
  places: [],
  tags: { names: [], typed: "" },
};

/** A publication of the post that a text was taken from. */
export type Went = Pick<Publication, "channel_id" | "state" | "planned_at">;

/** One piece of writing that Postwhere has not confirmed, as its browser keeps it. */
export interface Unsent {
  version: 1;
  /**
   * Its `Idempotency-Key`, per 00029 D3. Every window that holds this writing
   * sends it with this key, so API makes one post of it at most.
   */
  key: string;
  draft: Draft;
  /** What the draft held when it was started, opened or last saved. */
  base: Draft;
  /** The profile that narrows the channels. Empty for all of them. */
  profileId: string;
  /** The saved draft being written, as it was opened or last saved. */
  opened: SavedDraft | null;
  /** Where the post its text came from went. */
  source: Went[];
  /** What was sent, and when, until API says whether it took effect. */
  sent: { request: PublicationRequest; at: string } | null;
}

export function startWriting(draft: Draft = BLANK, profileId = ""): Unsent {
  return {
    version: 1,
    key: newIdempotencyKey(),
    draft,
    base: draft,
    profileId,
    opened: null,
    source: [],
    sent: null,
  };
}

/** An earlier text as new writing. It chooses no channel, not even the only one. */
export function again({ body, tags }: { body: string; tags: string[] }, source: Went[]): Unsent {
  const draft = { ...BLANK, body, picked: [], tags: { names: tags, typed: "" } };
  return {
    ...startWriting(draft),
    base: BLANK,
    source: source.map(({ channel_id, state, planned_at }) => ({ channel_id, state, planned_at })),
  };
}

/** Where sending it would repeat the post its text came from. */
export function alreadyWent({ source }: Unsent, channels: string[]): Went[] {
  return source.filter(
    ({ channel_id, state }) =>
      channels.includes(channel_id) && state !== "failed" && state !== "cancelled",
  );
}

/** The writing as it is kept while API has not answered. A repeat keeps the first request. */
export function submitting(unsent: Unsent, request: PublicationRequest, at: string): Unsent {
  return { ...unsent, sent: unsent.sent ?? { request, at } };
}

/**
 * The writing after API answered, or did not. A refusal says only that this
 * request did nothing: after an earlier one went unanswered, that one may still
 * have created the post, per 00011 D1.
 */
export function afterAnswer(unsent: Unsent, sent: Sent, repeated: boolean): Unsent {
  if (sent.kind === "created") {
    const { picked, timing, byHand, places } = unsent.draft;
    return startWriting(
      { ...BLANK, picked, timing: { when: timing.when, local: "" }, byHand, places },
      unsent.profileId,
    );
  }
  return sent.kind === "refused" && !repeated ? { ...unsent, sent: null } : unsent;
}

// Reading it back makes new objects, so identity says nothing.
function isChanged({ draft, base }: Unsent): boolean {
  return draft !== base && JSON.stringify(draft) !== JSON.stringify(base);
}

/** Whether losing it would lose words that no draft or post has. */
export function isUnsaved(unsent: Unsent): boolean {
  const { body, bodies } = unsent.draft;
  return (
    !!unsent.sent ||
    (isChanged(unsent) && [body, ...Object.values(bodies)].some((text) => text.trim()))
  );
}

export function needsKeeping(unsent: Unsent): boolean {
  return !!unsent.sent || !!unsent.opened || isChanged(unsent);
}

const PREFIX = "postwhere:unsent:";

/**
 * Unsent writing, in the browser's storage under its author and organization.
 * Where storage is refused or full, it lives as long as the page.
 */
export class UnsentStore {
  #storage: () => Storage;
  #held = new Map<string, Unsent>();

  constructor(
    storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">,
  ) {
    this.#storage = storage as () => Storage;
  }

  key(userId: string, organizationId: string): string {
    return `${PREFIX}${userId}:${organizationId}`;
  }

  read(userId: string, organizationId: string): Unsent | null {
    const key = this.key(userId, organizationId);
    const held = this.#held.get(key);
    if (held) return held;
    try {
      return parse(this.#storage().getItem(key));
    } catch {
      return null;
    }
  }

  /** Answers whether it will outlive the page. */
  write(userId: string, organizationId: string, unsent: Unsent): boolean {
    const key = this.key(userId, organizationId);
    this.#held.delete(key);
    try {
      if (needsKeeping(unsent)) this.#storage().setItem(key, JSON.stringify(unsent));
      else this.#storage().removeItem(key);
      return true;
    } catch {
      if (!needsKeeping(unsent)) return true;
      this.#held.set(key, unsent);
      return false;
    }
  }

  /** The organizations where a person has writing that only this browser holds. */
  unsaved(userId: string): string[] {
    const prefix = this.key(userId, "");
    return this.#keys(prefix)
      .map((key) => key.slice(prefix.length))
      .filter((id) => {
        const unsent = this.read(userId, id);
        return unsent && isUnsaved(unsent);
      });
  }

  clear(userId: string): void {
    for (const key of this.#keys(this.key(userId, ""))) {
      this.#held.delete(key);
      try {
        this.#storage().removeItem(key);
      } catch {}
    }
  }

  #keys(prefix: string): string[] {
    const keys = new Set(this.#held.keys());
    try {
      const storage = this.#storage();
      for (let index = 0; index < storage.length; index++) keys.add(storage.key(index) ?? "");
    } catch {}
    return [...keys].filter((key) => key.startsWith(prefix));
  }
}

/** Reads stored writing. Null for anything this version did not write. */
export function parse(text: string | null): Unsent | null {
  if (!text) return null;
  try {
    const read = JSON.parse(text) as Partial<Unsent> | null;
    const whole =
      read?.version === 1 &&
      typeof read.key === "string" &&
      typeof read.draft?.body === "string" &&
      typeof read.base?.body === "string";
    return whole ? (read as Unsent) : null;
  } catch {
    return null;
  }
}
