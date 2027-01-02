import {
  newIdempotencyKey,
  problemOf,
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
  /** The content of the post its text came from. */
  source: string | null;
  /** What was sent, and when, until API says whether it took effect. */
  sent: { request: PublicationRequest; at: string } | null;
  /** Why it was not saved or sent last, until it is changed or sent again. */
  refusal: string | null;
  /** API refused the open draft, because somebody saved, published or planned it since. */
  stopped: boolean;
}

export function startWriting(draft: Draft = BLANK, profileId = ""): Unsent {
  return {
    version: 1,
    key: newIdempotencyKey(),
    draft,
    base: draft,
    profileId,
    opened: null,
    source: null,
    sent: null,
    refusal: null,
    stopped: false,
  };
}

/** An earlier text as new writing. It chooses no channel, not even the only one. */
export function again(entry: { content_id: string; body: string; tags: string[] }): Unsent {
  const { content_id, body, tags } = entry;
  const draft = { ...BLANK, body, picked: [], tags: { names: tags, typed: "" } };
  return { ...startWriting(draft), base: BLANK, source: content_id };
}

/** Where sending to these channels would repeat what was made from the earlier text. */
export function alreadyWent(made: Publication[], channels: string[]): Publication[] {
  return made.filter(
    ({ channel_id, state }) =>
      channels.includes(channel_id) && state !== "failed" && state !== "cancelled",
  );
}

/**
 * The writing for another profile, without the ticked channels outside it. With
 * nothing written, a profile's only channel stands picked again.
 */
export function forProfile(unsent: Unsent, profileId: string, inside: string[]): Unsent {
  const { body, picked } = unsent.draft;
  const left = picked?.filter((id) => inside.includes(id)) ?? null;
  const draft = { ...unsent.draft, picked: left?.length || body ? left : null };
  const base = needsKeeping(unsent) ? unsent.base : draft;
  return { ...unsent, profileId, draft, base, refusal: null };
}

/** The writing as it is kept while API has not answered. A repeat keeps the first request. */
export function submitting(unsent: Unsent, request: PublicationRequest, at: string): Unsent {
  return { ...unsent, sent: unsent.sent ?? { request, at }, refusal: null };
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
  if (sent.kind === "unconfirmed") return unsent;
  return { ...unsent, sent: repeated ? unsent.sent : null, refusal: problemOf(sent) };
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

/** One person's writing in one organization, as it is now. */
export interface Kept {
  unsent: Unsent;
  /** False once the browser refused to keep it. It then lasts as long as the page. */
  kept: boolean;
  /** Another window sent or cleared what this one showed. */
  endedElsewhere: boolean;
}

/**
 * Unsent writing, in the browser's storage under its author and organization.
 * The storage is asked each time, so a page or window that missed a change
 * never writes over it.
 */
export class UnsentStore {
  #storage: () => Storage;
  #listeners = new Set<() => void>();
  // The last answer for each key, and the stored text it was read from.
  #last = new Map<string, Kept & { text: string | null }>();

  constructor(
    storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">,
  ) {
    this.#storage = storage as () => Storage;
  }

  key(userId: string, organizationId: string): string {
    return `${PREFIX}${userId}:${organizationId}`;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** The same object until the writing changes. */
  read(userId: string, organizationId: string): Kept {
    const key = this.key(userId, organizationId);
    const text = this.#text(key);
    const last = this.#last.get(key);
    if (last && last.text === text) return last;
    const unsent = parse(text);
    const now = {
      text,
      unsent: unsent ?? startWriting(),
      kept: true,
      endedElsewhere: !unsent && !!last && needsKeeping(last.unsent),
    };
    this.#last.set(key, now);
    return now;
  }

  /** Changes the writing that has this key. Other writing that took its place is left alone. */
  update(
    userId: string,
    organizationId: string,
    writing: string,
    change: (unsent: Unsent) => Unsent,
  ): Unsent {
    const { unsent } = this.read(userId, organizationId);
    const next = unsent.key === writing ? change(unsent) : unsent;
    if (next !== unsent) {
      const key = this.key(userId, organizationId);
      let kept = true;
      try {
        if (needsKeeping(next)) this.#storage().setItem(key, JSON.stringify(next));
        else this.#storage().removeItem(key);
      } catch {
        kept = !needsKeeping(next);
      }
      this.#last.set(key, { text: this.#text(key), unsent: next, kept, endedElsewhere: false });
    }
    for (const listener of this.#listeners) listener();
    return next;
  }

  /** The organizations where a person has writing that only this browser holds. */
  unsaved(userId: string): string[] {
    const prefix = this.key(userId, "");
    return this.#keys(prefix)
      .map((key) => key.slice(prefix.length))
      .filter((id) => isUnsaved(this.read(userId, id).unsent));
  }

  clear(userId: string): void {
    for (const key of this.#keys(this.key(userId, ""))) {
      this.#last.delete(key);
      try {
        this.#storage().removeItem(key);
      } catch {}
    }
    for (const listener of this.#listeners) listener();
  }

  #text(key: string): string | null {
    try {
      return this.#storage().getItem(key);
    } catch {
      return null;
    }
  }

  #keys(prefix: string): string[] {
    const keys = new Set(this.#last.keys());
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
