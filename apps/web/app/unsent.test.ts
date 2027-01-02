import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { Publication, PublicationRequest, SavedDraft, Sent } from "./publishing.ts";
import {
  BLANK,
  UnsentStore,
  again,
  afterAnswer,
  alreadyWent,
  forProfile,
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
    assert.match(answer.refusal!, /refused/);
    assert.equal(submitting(answer, request, "now").refusal, null);
  });

  test("stays unconfirmed after a refused repeat, because the first may have taken effect", () => {
    const answer = afterAnswer(submitting(written(), request, "now"), refused, true);
    assert.deepEqual(answer.sent?.request, request);
    assert.match(answer.refusal!, /refused/);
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

describe("forProfile", () => {
  const ticked = (body: string): Unsent => {
    const draft = { ...BLANK, body, picked: ["chn_1", "chn_2"] };
    return { ...startWriting(draft), base: body ? BLANK : draft };
  };

  test("leaves out the ticked channels that are not in it", () => {
    const moved = forProfile(ticked("Hello"), "prof_2", ["chn_2", "chn_3"]);
    assert.equal(moved.profileId, "prof_2");
    assert.deepEqual(moved.draft.picked, ["chn_2"]);
    assert.deepEqual(forProfile(ticked("Hello"), "prof_2", ["chn_3"]).draft.picked, []);
  });

  test("drops a refusal, because what was refused has changed", () => {
    const answer = afterAnswer(submitting(ticked("Hello"), request, "now"), refused, false);
    assert.equal(forProfile(answer, "prof_2", []).refusal, null);
  });

  test("offers its only channel again where nothing is written, and that is nothing to keep", () => {
    const moved = forProfile(ticked(""), "prof_2", ["chn_3"]);
    assert.equal(moved.draft.picked, null);
    assert.equal(needsKeeping(moved), false);
  });
});

describe("UnsentStore", () => {
  /** Puts writing in the store, as typing does. */
  function put(store: UnsentStore, organizationId: string, writing: Unsent, userId = "usr_1") {
    const { key } = store.read(userId, organizationId).unsent;
    store.update(userId, organizationId, key, () => writing);
    return store.read(userId, organizationId);
  }

  test("keeps writing for its author and organization alone", () => {
    const storage = shelf();
    const writing = written();
    assert.equal(put(new UnsentStore(() => storage), "org_1", writing).kept, true);
    const reloaded = new UnsentStore(() => storage);
    assert.deepEqual(reloaded.read("usr_1", "org_1").unsent, writing);
    for (const [user, organization] of [
      ["usr_1", "org_2"],
      ["usr_2", "org_1"],
    ]) {
      assert.equal(needsKeeping(reloaded.read(user, organization).unsent), false);
    }
  });

  test("answers the same object until something changes", () => {
    const store = new UnsentStore(() => shelf());
    assert.equal(store.read("usr_1", "org_1"), store.read("usr_1", "org_1"));
    const now = put(store, "org_1", written());
    assert.equal(store.read("usr_1", "org_1"), now);
  });

  test("keeps nothing once there is nothing to keep", () => {
    const storage = shelf();
    const store = new UnsentStore(() => storage);
    put(store, "org_1", written());
    put(store, "org_1", startWriting());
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
      put(store, "org_1", writing);
      store.read("usr_1", "org_2");
      const now = store.read("usr_1", "org_1");
      assert.equal(now.unsent, writing);
      assert.equal(now.kept, false);
      assert.deepEqual(store.unsaved("usr_1"), ["org_1"]);
    }
  });

  test("shows what another window did", () => {
    const storage = shelf();
    const here = new UnsentStore(() => storage);
    const there = new UnsentStore(() => storage);
    const writing = written();
    put(here, "org_1", writing);
    assert.deepEqual(there.read("usr_1", "org_1").unsent, writing);
    put(there, "org_1", startWriting());
    const ended = here.read("usr_1", "org_1");
    assert.equal(ended.endedElsewhere, true);
    assert.equal(needsKeeping(ended.unsent), false);
    assert.equal(put(here, "org_1", written("Next")).endedElsewhere, false);
  });

  test("lets a late answer change only the writing it was for", () => {
    const storage = shelf();
    const store = new UnsentStore(() => storage);
    const { unsent } = put(store, "org_1", submitting(written(), request, "now"));
    const next = written("Newer");
    put(new UnsentStore(() => storage), "org_1", next);
    store.update("usr_1", "org_1", unsent.key, (unsent) => afterAnswer(unsent, created, false));
    assert.deepEqual(store.read("usr_1", "org_1").unsent, next);
  });

  test("brings nothing back after signing out", () => {
    const storage = shelf();
    const store = new UnsentStore(() => storage);
    const { unsent } = put(store, "org_1", submitting(written(), request, "now"));
    store.clear("usr_1");
    store.update("usr_1", "org_1", unsent.key, (unsent) => afterAnswer(unsent, refused, false));
    assert.equal(storage.items.size, 0);
    assert.equal(needsKeeping(store.read("usr_1", "org_1").unsent), false);
  });

  test("ignores what it cannot read", () => {
    const storage = shelf();
    const store = new UnsentStore(() => storage);
    for (const text of ["", "{", "null", "[]", '{"version":0}', '{"version":1,"draft":{}}']) {
      storage.items.set(store.key("usr_1", "org_1"), text);
      assert.equal(needsKeeping(store.read("usr_1", "org_1").unsent), false, text);
    }
  });

  test("names where a person has unsaved writing, and removes only theirs", () => {
    const storage = shelf();
    const store = new UnsentStore(() => storage);
    put(store, "org_1", written());
    const { draft } = written();
    put(store, "org_2", { ...written(), draft, base: draft, opened: {} as SavedDraft });
    put(store, "org_1", written(), "usr_10");
    storage.items.set("other", "x");
    assert.deepEqual(store.unsaved("usr_1"), ["org_1"]);
    store.clear("usr_1");
    assert.deepEqual([...storage.items.keys()].sort(), ["other", store.key("usr_10", "org_1")]);
  });
});

describe("using a text again", () => {
  const entry = { content_id: "cnt_1", body: "Hello", tags: ["Launch"] };

  test("takes the text and tags, and chooses no channel, even the only one", () => {
    const { draft, key, source } = again(entry);
    assert.deepEqual(draft, {
      ...BLANK,
      body: "Hello",
      tags: { names: ["Launch"], typed: "" },
      picked: [],
    });
    assert.equal(source, "cnt_1");
    assert.notEqual(key, again(entry).key);
  });

  test("warns of the chosen channels its post went to, or may have, or will", () => {
    const states = ["published", "failed", "scheduled", "cancelled", "outcome_unknown"] as const;
    const made = states.map(
      (state, index) => ({ channel_id: `chn_${index + 1}`, state }) as Publication,
    );
    const chosen = ["chn_1", "chn_2", "chn_3", "chn_4", "chn_5", "chn_6"];
    assert.deepEqual(
      alreadyWent(made, chosen).map(({ channel_id }) => channel_id),
      ["chn_1", "chn_3", "chn_5"],
    );
    assert.deepEqual(alreadyWent(made, ["chn_2"]), []);
  });
});
