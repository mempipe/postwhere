import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  arranged,
  askOf,
  byDay,
  elsewhere,
  elsewhereLabel,
  entriesOf,
  entryOf,
  forToday,
  inProfile,
  needsPerson,
  summaryOf,
  tagged,
  type Item,
} from "./entries.ts";
import type { ManualRecord, Publication, PublicationState, Reminder } from "./publishing.ts";
import type { Part } from "./schedules.ts";

const now = new Date(2026, 11, 29, 10, 0);
const SOON = new Date(2026, 11, 29, 12, 0).toISOString();
const LATER = new Date(2026, 11, 30, 9, 0).toISOString();
const EARLIER = new Date(2026, 11, 29, 9, 0).toISOString();
const LONG_AGO = new Date(2026, 11, 10, 9, 0).toISOString();

function publication(
  id: string,
  state: PublicationState,
  planned_at: string,
  own: Partial<Publication> = {},
): Publication {
  return {
    id,
    organization_id: "org_a",
    channel_id: "chn_1",
    content_id: "cnt_1",
    body: "x",
    state,
    planned_at,
    tolerance_seconds: 1800,
    deadline: planned_at,
    remote_id: null,
    remote_url: null,
    tags: [],
    revision: 1,
    ...own,
  };
}

function reminder(id: string, planned_at: string, own: Partial<Reminder> = {}): Reminder {
  return {
    id,
    organization_id: "org_a",
    network: "Reddit",
    account: "u/acme",
    body: "x",
    planned_at,
    state: "waiting",
    content_id: "cnt_1",
    tags: [],
    revision: 1,
    ...own,
  };
}

function record(id: string, published_at: string, own: Partial<ManualRecord> = {}): ManualRecord {
  return {
    id,
    content_id: "cnt_1",
    network: "Reddit",
    account: "u/acme",
    body: "x",
    published_at,
    remote_url: "https://example.com/1",
    reported_by: "usr_1",
    tags: [],
    ...own,
  };
}

const ids = (entries: { items: Item[] }[]) => entries.map(({ items }) => items.map(({ id }) => id));

describe("entriesOf", () => {
  test("makes one entry of the same text, for the same time, from one piece of writing", () => {
    const entries = entriesOf([
      publication("pub_2", "failed", SOON, { channel_id: "chn_2" }),
      publication("pub_1", "published", SOON),
      reminder("rem_1", SOON),
    ]);
    assert.deepEqual(ids(entries), [["pub_1", "pub_2", "rem_1"]]);
    assert.equal(entries[0].id, "pub_1");
  });

  test("keeps apart a channel with its own text or time, and separate writing", () => {
    const entries = entriesOf([
      publication("pub_1", "scheduled", SOON),
      publication("pub_2", "scheduled", SOON, { body: "Its own" }),
      publication("pub_3", "scheduled", LATER),
      publication("pub_4", "scheduled", SOON, { content_id: "cnt_2" }),
    ]);
    assert.equal(entries.length, 4);
  });

  test("reads one instant however it is written", () => {
    const entries = entriesOf([
      publication("pub_1", "scheduled", "2026-12-29T10:00:00Z"),
      publication("pub_2", "scheduled", "2026-12-29T10:00:00.000Z"),
    ]);
    assert.equal(entries.length, 1);
  });

  test("keeps a post recorded by hand apart, at the time it went live", () => {
    const entries = entriesOf([publication("pub_1", "published", SOON), record("rec_1", SOON)]);
    assert.deepEqual(ids(entries), [["pub_1"], ["rec_1"]]);
    assert.equal(entries[1].at, SOON);
  });
});

describe("needsPerson", () => {
  test("holds what a person has to settle", () => {
    for (const item of [
      publication("pub_1", "awaiting_approval", LATER),
      // Expired.
      publication("pub_2", "awaiting_approval", LONG_AGO),
      publication("pub_3", "outcome_unknown", LONG_AGO),
      publication("pub_4", "failed", EARLIER),
      reminder("rem_1", EARLIER),
      reminder("rem_2", LONG_AGO),
    ]) {
      assert.equal(needsPerson(item, now), true, item.id);
    }
    for (const item of [
      publication("pub_1", "scheduled", LATER),
      publication("pub_2", "publishing", EARLIER),
      publication("pub_3", "published", EARLIER),
      publication("pub_4", "cancelled", EARLIER),
      reminder("rem_1", SOON),
      record("rec_1", EARLIER),
    ]) {
      assert.equal(needsPerson(item, now), false, item.id);
    }
  });

  test("lets a failure go after a week", () => {
    const at = (day: number) => new Date(2026, 11, day, 0, 0).toISOString();
    assert.equal(needsPerson(publication("pub_1", "failed", at(22)), now), true);
    assert.equal(needsPerson(publication("pub_1", "failed", at(21)), now), false);
  });
});

test("askOf names the most pressing thing, and who asks it", () => {
  const failed = publication("pub_1", "failed", EARLIER);
  const unknown = publication("pub_2", "outcome_unknown", EARLIER, { channel_id: "chn_2" });
  const [entry] = entriesOf([failed, unknown]);
  assert.deepEqual(askOf(entry, now), { ask: "check", item: unknown });
  assert.equal(askOf(entriesOf([publication("pub_1", "published", EARLIER)])[0], now), null);
});

test("summaryOf says how the channels of one entry stand", () => {
  const sum = (...states: PublicationState[]) =>
    summaryOf(
      entriesOf(
        states.map((state, i) => publication(`pub_${i}`, state, EARLIER, { channel_id: `c${i}` })),
      )[0],
      now,
    );
  assert.equal(sum("published"), "Published");
  assert.equal(sum("published", "published"), "Published");
  assert.equal(sum("published", "failed"), "1 needs you, 1 published");
  assert.equal(sum("failed", "outcome_unknown", "publishing"), "2 need you, 1 publishing");
});

describe("arranged", () => {
  const settled = publication("pub_1", "published", EARLIER);
  const beside = publication("pub_2", "outcome_unknown", EARLIER, { channel_id: "chn_2" });
  const next = publication("pub_3", "scheduled", LATER, { content_id: "cnt_2" });
  const sooner = publication("pub_4", "scheduled", SOON, { content_id: "cnt_3" });
  const old = publication("pub_5", "failed", LONG_AGO, { content_id: "cnt_4" });
  const late = reminder("rem_1", LONG_AGO, { content_id: "cnt_5" });

  test("puts what needs a person first, each part in the order to read it", () => {
    const { needs, waiting, finished } = arranged(
      entriesOf([settled, beside, next, sooner, old, late, record("rec_1", EARLIER)]),
      now,
    );
    // One channel that needs a person brings the whole entry.
    assert.deepEqual(ids(needs), [["rem_1"], ["pub_1", "pub_2"]]);
    assert.deepEqual(ids(waiting), [["pub_4"], ["pub_3"]]);
    assert.deepEqual(ids(finished), [["rec_1"], ["pub_5"]]);
  });

  test("waits while any channel can still go out", () => {
    const { waiting } = arranged(
      entriesOf([settled, publication("pub_2", "publishing", EARLIER, { channel_id: "chn_2" })]),
      now,
    );
    assert.deepEqual(ids(waiting), [["pub_1", "pub_2"]]);
  });
});

describe("narrowing", () => {
  const profile = { id: "prof_1", name: "Acme", channel_ids: ["chn_1"] };
  const inside = publication("pub_1", "published", EARLIER);
  const beside = publication("pub_2", "failed", EARLIER, { channel_id: "chn_2" });
  const outside = publication("pub_3", "failed", LATER, { channel_id: "chn_2" });

  test("keeps every channel of an entry that reaches the profile", () => {
    const entries = entriesOf([inside, beside, outside]).filter((e) => inProfile(e, profile));
    assert.deepEqual(ids(entries), [["pub_1", "pub_2"]]);
  });

  test("leaves out no reminder or record, which are in no profile", () => {
    const entries = entriesOf([reminder("rem_1", LATER), record("rec_1", EARLIER)]);
    assert.equal(entries.filter((e) => inProfile(e, profile)).length, 2);
  });

  test("keeps what has the tag", () => {
    const entries = entriesOf([
      publication("pub_1", "scheduled", SOON, { tags: ["Launch"] }),
      publication("pub_2", "scheduled", LATER),
    ]);
    assert.deepEqual(ids(entries.filter((e) => tagged(e, "Launch"))), [["pub_1"]]);
    assert.equal(entries.filter((e) => tagged(e, "")).length, 2);
  });

  test("finds the entry that holds an item", () => {
    const entries = entriesOf([inside, beside, outside]);
    assert.equal(entryOf(entries, "pub_2")?.id, "pub_1");
    assert.equal(entryOf(entries, "pub_9"), undefined);
  });
});

describe("forToday", () => {
  test("orders what needs a person by what it asks, and counts the rest", () => {
    const entries = entriesOf([
      publication("pub_1", "failed", EARLIER, { content_id: "cnt_1" }),
      publication("pub_2", "outcome_unknown", EARLIER, { content_id: "cnt_2" }),
      reminder("rem_1", EARLIER, { content_id: "cnt_3" }),
      publication("pub_3", "awaiting_approval", LATER, { content_id: "cnt_4" }),
      publication("pub_4", "awaiting_approval", LONG_AGO, { content_id: "cnt_5" }),
      publication("pub_5", "scheduled", SOON, { content_id: "cnt_6" }),
      publication("pub_6", "published", EARLIER, { content_id: "cnt_7" }),
    ]);
    const today = forToday(arranged(entries, now), now);
    assert.deepEqual(ids(today.priorities), [["pub_3"], ["rem_1"], ["pub_2"]]);
    assert.equal(today.remaining, 2);
    assert.deepEqual(ids(today.upcoming), [["pub_5"]]);
    assert.deepEqual(today.recent, []);
  });

  test("shows what was just published once nothing needs a person", () => {
    const entries = entriesOf([
      publication("pub_1", "published", EARLIER),
      publication("pub_2", "cancelled", EARLIER, { content_id: "cnt_2" }),
      record("rec_1", EARLIER),
    ]);
    assert.deepEqual(ids(forToday(arranged(entries, now), now).recent), [["pub_1"]]);
  });
});

test("byDay groups by the browser's day, in the order given", () => {
  const entries = entriesOf([
    publication("pub_1", "scheduled", EARLIER),
    publication("pub_2", "scheduled", SOON),
    publication("pub_3", "scheduled", LATER),
  ]);
  assert.deepEqual(
    byDay(entries).map(({ entries }) => entries.length),
    [2, 1],
  );
});

describe("elsewhere", () => {
  function part(id: string, publications: Publication[] | null, failed = false): Part {
    return {
      organization: { id, name: id },
      schedule: publications && {
        publications,
        reminders: [],
        list: {
          channels: [],
          profiles: [],
          threads_redirect: false,
          linkedin_profiles: false,
          linkedin_pages: false,
        },
        from: now,
      },
      failed,
      seen: 1,
    };
  }
  const late = publication("pub_1", "failed", EARLIER);

  test("names the other organizations that need a person, and those not checked", () => {
    const found = elsewhere(
      [
        part("org_a", [late]),
        part("org_b", [late, publication("pub_2", "outcome_unknown", SOON)]),
        part("org_c", []),
        part("org_d", null, true),
        // It answered before, so what it said then may be out of date.
        part("org_e", [late], true),
        part("org_f", null),
      ],
      "org_a",
      now,
    );
    assert.deepEqual(
      found.map(({ organization, count, unchecked }) => [organization.id, count, unchecked]),
      [
        ["org_b", 2, false],
        ["org_c", 0, false],
        ["org_d", null, true],
        ["org_e", 1, true],
        ["org_f", null, false],
      ],
    );
  });

  test("says it in one line", () => {
    const found = (count: number, unchecked = false, name = "Studio") => ({
      organization: { id: name, name },
      count,
      unchecked,
    });
    assert.equal(elsewhereLabel([found(0)]), null);
    assert.equal(elsewhereLabel([found(1), found(0)]), "1 in Studio");
    assert.equal(elsewhereLabel([found(1), found(2)]), "3 in 2 organizations");
    assert.equal(elsewhereLabel([found(0, true)]), "Studio not checked");
    assert.equal(
      elsewhereLabel([found(2), found(0, true, "Lab")]),
      "2 in Studio · Lab not checked",
    );
  });
});
