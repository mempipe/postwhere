import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  describeAction,
  detailsOf,
  keyName,
  nameOf,
  recordOf,
  type ActivityEntry,
} from "./activity.ts";
import { formatTime } from "./publishing.ts";

function entry(
  action: ActivityEntry["action"],
  changes: Record<string, [from: unknown, to: unknown]> = {},
  manual = false,
): ActivityEntry {
  return {
    id: "act_1",
    publication_id: manual ? null : "pub_1",
    manual_record_id: manual ? "rec_1" : null,
    reminder_id: null,
    action,
    actor_id: "usr_1",
    at: "2026-12-30T09:00:00Z",
    changes: Object.fromEntries(
      Object.entries(changes).map(([field, [from, to]]) => [field, { from, to }]),
    ),
  };
}

const EARLY = "2027-01-05T09:00:00Z";
const LATE = "2027-01-06T09:00:00Z";

describe("what an entry says was done", () => {
  for (const [said, what] of [
    [
      "created this, for a member to approve",
      entry("create", { state: [null, "awaiting_approval"] }),
    ],
    ["created this", entry("create", { state: [null, "scheduled"] })],
    ["changed the text", entry("edit", { body: ["a", "b"] })],
    [
      "changed the text and the time",
      entry("edit", { planned_at: [EARLY, LATE], body: ["a", "b"] }),
    ],
    ["changed the allowed delay", entry("edit", { tolerance_seconds: [300, 600] })],
    ["approved this", entry("approve", { state: ["awaiting_approval", "scheduled"] })],
    [
      "cancelled this before it was approved",
      entry("cancel", { state: ["awaiting_approval", "cancelled"] }),
    ],
    ["cancelled this", entry("cancel", { state: ["scheduled", "cancelled"] })],
    [
      "set this to be sent again after it failed",
      entry("retry", { state: ["failed", "scheduled"] }),
    ],
    ["said that the post is there", entry("resolve", { state: ["outcome_unknown", "published"] })],
    ["said that nothing was posted", entry("resolve", { state: ["outcome_unknown", "failed"] })],
    ["recorded a post published by hand", entry("create", {}, true)],
    ["removed the record of a post published by hand", entry("remove", {}, true)],
  ] as const) {
    test(said, () => assert.equal(describeAction(what), said));
  }
});

describe("what an entry changed", () => {
  const shown = (what: ActivityEntry) => detailsOf(what).map(({ label, value }) => [label, value]);

  test("an edit shows the old and the new value", () => {
    assert.deepEqual(
      shown(
        entry("edit", {
          tolerance_seconds: [300, 5400],
          planned_at: [EARLY, LATE],
          body: ["Before", "After"],
        }),
      ),
      [
        ["Old text", "Before"],
        ["New text", "After"],
        ["Old time", formatTime(EARLY)],
        ["New time", formatTime(LATE)],
        ["Old allowed delay", "5 minutes"],
        ["New allowed delay", "90 minutes"],
      ],
    );
  });

  test("a post recorded by hand reads the same from its removal as from its creation", () => {
    const record = {
      account: "u/acme",
      body: "We are live!",
      network: "Reddit",
      published_at: EARLY,
      remote_url: "https://example.com/1",
      reported_by: "usr_2",
    };
    const all = (change: (value: string) => [unknown, unknown]) =>
      Object.fromEntries(Object.entries(record).map(([field, value]) => [field, change(value)]));
    assert.deepEqual(
      recordOf(
        entry(
          "create",
          all((value) => [null, value]),
          true,
        ),
      ),
      record,
    );
    assert.deepEqual(
      recordOf(
        entry(
          "remove",
          all((value) => [value, null]),
          true,
        ),
      ),
      record,
    );
  });

  test("a change of state alone shows nothing more", () => {
    assert.deepEqual(shown(entry("approve", { state: ["awaiting_approval", "scheduled"] })), []);
  });
});

test("a person or key without a name is shown by id", () => {
  const names = new Map([
    ["usr_1", "Sam"],
    ["key_1", "Writer"],
  ]);
  assert.equal(nameOf("usr_1", names), "Sam");
  assert.equal(nameOf("key_1", names), "The API key Writer");
  assert.equal(nameOf("usr_2", names), "Someone not listed under Members (usr_2)");
  assert.equal(nameOf("key_2", names), "An API key (key_2)");
  assert.equal(nameOf("usr_1", null), "usr_1", "names that could not be loaded");
});

test("keys that share a name are told apart by how they start", () => {
  assert.equal(keyName("Writer", "TmQOmZ"), "Writer (TmQOmZ…)");
  assert.equal(keyName("Writer", null), "Writer");
});

test("a post planned by hand is told apart from one Postwhere sends", () => {
  const planned = { publication_id: null, reminder_id: "rem_1" };
  const said = (made: ActivityEntry) => describeAction({ ...made, ...planned });
  assert.equal(said(entry("create")), "planned a post to publish by hand");
  assert.equal(
    said(entry("edit", { network: ["Redit", "Reddit"], planned_at: [EARLY, LATE] })),
    "changed the network and the time of a post to publish by hand",
  );
  assert.equal(said(entry("cancel")), "cancelled a post planned to be published by hand");
  assert.equal(
    said(entry("create", {}, true)),
    "recorded a post that was planned to be published by hand",
  );
});
