import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { PublicationRequest, SavedDraft, Sent } from "./publishing.ts";
import {
  BLANK,
  UnsentStore,
  again,
  afterAnswer,
  alreadyWent,
  isUnsaved,
  needsKeeping,
  startWriting,
  submitting,
  type Unsent,
} from "./unsent.ts";

const request: PublicationRequest = { body: "Hello", publications: [{ channel_id: "chn_1" }] };
const written = (body = "Hello"): Unsent => {
  const unsent = startWriting();
  return { ...unsent, draft: { ...unsent.draft, body } };
};
const created: Sent = { kind: "created", publications: [], reminders: [] };
const silent: Sent = { kind: "unconfirmed", reason: "Failed to fetch" };
const refused: Sent = { kind: "refused", status: 422, code: "invalid_body" };

/** A browser's storage, shared by its windows. */
function shelf(full = false) {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error("QuotaExceededError");
      items.set(key, value);
    },
    removeItem: (key: string) => void items.delete(key),
    key: (index: number) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

describe("sending", () => {
  test("keeps one key for a piece of writing, whatever window sends it", () => {
    const writing = written();
    const first = submitting(writing, request, "2027-01-02T00:00:00Z");
    const other = submitting(structuredClone(writing), request, "2027-01-02T00:00:01Z");
    assert.match(first.key, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(other.key, first.key);
  });

  test("repeats the first request, unchanged, after no answer", () => {
    const sent = afterAnswer(submitting(written(), request, "2027-01-02T00:00:00Z"), silent, false);
    assert.deepEqual(sent.sent?.request, request);
    const edited = submitting(sent, { ...request, body: "Edited" }, "2027-01-02T00:05:00Z");
    assert.deepEqual(edited.sent, { request, at: "2027-01-02T00:00:00Z" });
    assert.equal(edited.key, sent.key);
  });

  test("unlocks after a refusal of the first send, which created nothing", () => {
    const answer = afterAnswer(submitting(written(), request, "now"), refused, false);
    assert.equal(answer.sent, null);
    assert.equal(answer.draft.body, "Hello");
  });

  test("stays unconfirmed after a refused repeat, because the first may have taken effect", () => {
    const answer = afterAnswer(submitting(written(), request, "now"), refused, true);
    assert.deepEqual(answer.sent?.request, request);
  });

  test("starts over once created, on the same channels, with a new key", () => {
    const writing = written();
    writing.draft = {
      ...writing.draft,
      picked: ["chn_1"],
      bodies: { chn_1: "Its own" },
      tags: { names: ["Launch"], typed: "" },
      timing: { when: "later", local: "2027-01-03T10:00" },
    };
    const next = afterAnswer(submitting(writing, request, "now"), created, false);
    assert.notEqual(next.key, writing.key);
    assert.deepEqual(next.draft, {
      ...BLANK,
      picked: ["chn_1"],
      timing: { when: "later", local: "" },
    });
    assert.equal(needsKeeping(next), false);
  });
});

describe("isUnsaved", () => {
  const saved = { content_id: "cnt_1", revision: 1 } as SavedDraft;

  test("holds for text that no draft has", () => {
    assert.equal(isUnsaved(startWriting()), false);
    assert.equal(isUnsaved(written("  ")), false);
    assert.equal(isUnsaved(written()), true);
    const own = startWriting();
    own.draft = { ...own.draft, bodies: { chn_1: "Only here" } };
    assert.equal(isUnsaved(own), true);
    const opened = { ...written(), opened: saved };
    assert.equal(isUnsaved({ ...opened, base: opened.draft }), false);
  });

  test("survives being read back, which makes new objects", () => {
    const opened = { ...written(), opened: saved };
    opened.base = opened.draft;
    assert.equal(isUnsaved(structuredClone(opened)), false);
  });

  test("holds while nobody knows whether it was created", () => {
    assert.equal(isUnsaved(submitting(startWriting(), request, "now")), true);
  });
});

describe("UnsentStore", () => {
  test("keeps writing for its author and organization alone", () => {
    const storage = shelf();
    const writing = written();
    assert.equal(new UnsentStore(() => storage).write("usr_1", "org_1", writing), true);
    const reloaded = new UnsentStore(() => storage);
    assert.deepEqual(reloaded.read("usr_1", "org_1"), writing);
    assert.equal(reloaded.read("usr_1", "org_2"), null);
    assert.equal(reloaded.read("usr_2", "org_1"), null);
  });

  test("keeps nothing once there is nothing to keep", () => {
    const storage = shelf();
    const store = new UnsentStore(() => storage);
    store.write("usr_1", "org_1", written());
    store.write("usr_1", "org_1", startWriting());
    assert.equal(storage.items.size, 0);
  });

  test("says when the browser cannot keep it, and holds it while the page lives", () => {
    for (const open of [
      () => shelf(true),
      () => {
        throw new Error("SecurityError");
      },
    ]) {
      const store = new UnsentStore(open);
      const writing = written();
      assert.equal(store.write("usr_1", "org_1", writing), false);
      assert.deepEqual(store.read("usr_1", "org_1"), writing);
    }
  });

  test("ignores what it cannot read", () => {
    const storage = shelf();
    const store = new UnsentStore(() => storage);
    for (const text of ["", "{", "null", "[]", '{"version":0}', '{"version":1,"draft":{}}']) {
      storage.items.set(store.key("usr_1", "org_1"), text);
      assert.equal(store.read("usr_1", "org_1"), null, text);
    }
  });

  test("names where a person has unsaved writing, and removes only theirs", () => {
    const storage = shelf();
    const store = new UnsentStore(() => storage);
    store.write("usr_1", "org_1", written());
    store.write("usr_1", "org_2", { ...written(), base: written().draft });
    store.write("usr_10", "org_1", written());
    storage.items.set("other", "x");
    assert.deepEqual(store.unsaved("usr_1"), ["org_1"]);
    store.clear("usr_1");
    assert.deepEqual([...storage.items.keys()].sort(), ["other", store.key("usr_10", "org_1")]);
  });
});

describe("using a text again", () => {
  const source = [
    { channel_id: "chn_1", state: "published" as const, planned_at: "2027-01-01T00:00:00Z" },
    { channel_id: "chn_2", state: "failed" as const, planned_at: "2027-01-01T00:00:00Z" },
    { channel_id: "chn_3", state: "scheduled" as const, planned_at: "2027-01-09T00:00:00Z" },
    { channel_id: "chn_4", state: "cancelled" as const, planned_at: "2027-01-01T00:00:00Z" },
    { channel_id: "chn_5", state: "outcome_unknown" as const, planned_at: "2027-01-01T00:00:00Z" },
  ];

  test("takes the text and tags, and chooses no channel, even the only one", () => {
    const { draft, key } = again({ body: "Hello", tags: ["Launch"] }, source);
    assert.deepEqual(draft, {
      ...BLANK,
      body: "Hello",
      tags: { names: ["Launch"], typed: "" },
      picked: [],
    });
    assert.notEqual(key, again({ body: "Hello", tags: [] }, source).key);
  });

  test("warns of the chosen channels its post went to, or may have, or will", () => {
    const writing = again({ body: "Hello", tags: [] }, source);
    const chosen = ["chn_1", "chn_2", "chn_3", "chn_4", "chn_5", "chn_6"];
    assert.deepEqual(
      alreadyWent(writing, chosen).map(({ channel_id }) => channel_id),
      ["chn_1", "chn_3", "chn_5"],
    );
    assert.deepEqual(alreadyWent(writing, ["chn_2"]), []);
  });
});
