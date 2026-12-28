import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { Answer } from "../api.ts";
import type { Publication, PublicationState } from "../publishing.ts";
import {
  answered,
  byProgress,
  changed,
  daysBefore,
  listed,
  narrowed,
  type Part,
  type Schedule,
} from "./schedules.ts";

function publication(
  id: string,
  state: PublicationState,
  planned_at: string,
  organization_id = "org_a",
  channel_id = "chn_1",
): Publication {
  return {
    id,
    organization_id,
    channel_id,
    content_id: "cnt_1",
    body: "x",
    state,
    planned_at,
    tolerance_seconds: 1800,
    deadline: planned_at,
    remote_id: null,
    remote_url: null,
    revision: 1,
  };
}

const from = new Date("2026-12-22T00:00:00Z");

function schedule(publications: Publication[] = []): Schedule {
  return {
    publications,
    list: { channels: [], profiles: [], threads_redirect: false },
    from,
  };
}

function part(id: string, publications: Publication[] = [], seen = 1): Part {
  return { organization: { id, name: id }, schedule: schedule(publications), failed: false, seen };
}

const a = part("org_a", [publication("pub_1", "scheduled", "2026-12-29T10:00:00Z")]);
const b = part("org_b", [publication("pub_2", "scheduled", "2026-12-29T11:00:00Z", "org_b")]);

describe("listed", () => {
  test("drops an organization at once when Auth no longer lists it", () => {
    assert.deepEqual(listed([a, b], [b.organization]), [b]);
  });

  test("adds a new one that has not loaded, and keeps what the others showed", () => {
    const renamed = { id: "org_a", name: "Renamed" };
    const c = { id: "org_c", name: "org_c" };
    assert.deepEqual(listed([a], [renamed, c]), [
      { ...a, organization: renamed },
      { organization: c, schedule: null, failed: false, seen: 0 },
    ]);
  });
});

describe("answered", () => {
  const down: Answer<Schedule> = { kind: "unconfirmed", reason: "down" };

  test("shows each schedule as it loads, without waiting for the others", () => {
    const waiting = listed([], [a.organization, b.organization]);
    const loaded = answered(waiting, "org_b", 1, { kind: "answered", value: b.schedule! });
    assert.deepEqual(loaded, [waiting[0], b]);
  });

  test("drops an organization in which API no longer finds the person", () => {
    const lost: Answer<Schedule> = { kind: "refused", status: 404, code: "not_found" };
    assert.deepEqual(answered([a, b], "org_b", 2, lost), [a]);
  });

  test("marks a schedule that did not load, and keeps what it showed", () => {
    for (const answer of [
      down,
      { kind: "refused", status: 401, code: "unauthorized" } as const,
      // A proxy's own 404 page has no code from API.
      { kind: "refused", status: 404, code: "unknown" } as const,
    ]) {
      const failed = answered([a, b], "org_b", 2, answer);
      assert.deepEqual(failed, [a, { ...b, failed: true, seen: 2 }]);
      const recovered = answered(failed, "org_b", 3, { kind: "answered", value: schedule() });
      assert.deepEqual(recovered[1], part("org_b", [], 3));
    }
  });

  test("ignores an answer older than what is shown, or for a dropped organization", () => {
    const old: Answer<Schedule> = { kind: "answered", value: schedule() };
    const approved = publication("pub_1", "cancelled", "2026-12-29T10:00:00Z");
    const parts = changed([a, b], approved, 5);
    assert.deepEqual(parts, [part("org_a", [approved], 5), b]);
    assert.deepEqual(answered(parts, "org_a", 4, old), parts);
    assert.deepEqual(answered(parts, "org_gone", 6, old), parts);
  });
});

describe("byProgress", () => {
  test("puts what is unfinished first, soonest first, and the rest latest first", () => {
    const { unfinished, finished } = byProgress([
      publication("pub_1", "published", "2026-12-27T10:00:00Z"),
      publication("pub_2", "scheduled", "2027-01-15T10:00:00Z"),
      publication("pub_3", "failed", "2026-12-28T10:00:00Z", "org_b"),
      publication("pub_4", "awaiting_approval", "2026-12-28T09:00:00Z", "org_b"),
      publication("pub_5", "scheduled", "2026-12-30T10:00:00Z", "org_b"),
      publication("pub_6", "cancelled", "2026-12-26T10:00:00Z"),
      publication("pub_7", "publishing", "2026-12-29T10:00:00Z"),
      publication("pub_8", "outcome_unknown", "2026-12-01T10:00:00Z"),
      publication("pub_9", "preparing", "2026-12-29T10:01:00Z"),
    ]);
    assert.deepEqual(
      unfinished.map(({ id }) => id),
      ["pub_8", "pub_4", "pub_7", "pub_9", "pub_5", "pub_2"],
    );
    assert.deepEqual(
      finished.map(({ id }) => id),
      ["pub_3", "pub_1", "pub_6"],
    );
  });
});

describe("narrowed", () => {
  const support = part("org_a", [
    publication("pub_1", "scheduled", "2026-12-29T10:00:00Z", "org_a", "chn_1"),
    publication("pub_2", "scheduled", "2026-12-29T11:00:00Z", "org_a", "chn_2"),
  ]);
  support.schedule!.list.profiles = [{ id: "prof_1", name: "Support", channel_ids: ["chn_2"] }];
  const other = part("org_b", [publication("pub_3", "scheduled", "2026-12-29T12:00:00Z", "org_b")]);
  const ids = (parts: Part[], organizationId: string, profileId: string) =>
    narrowed(parts, organizationId, profileId).publications.map(({ id }) => id);

  test("shows every organization, one of them, or one of its profiles", () => {
    assert.deepEqual(ids([support, other], "", ""), ["pub_1", "pub_2", "pub_3"]);
    assert.deepEqual(ids([support, other], "org_a", ""), ["pub_1", "pub_2"]);
    assert.deepEqual(ids([support, other], "org_a", "prof_1"), ["pub_2"]);
  });

  test("chooses the only organization, so its profiles can be chosen", () => {
    assert.equal(narrowed([support], "", "").chosen, support);
    assert.deepEqual(ids([support], "", "prof_1"), ["pub_2"]);
  });

  test("widens again when the organization or the profile is gone", () => {
    assert.deepEqual(ids([support, other], "org_gone", "prof_1"), ["pub_1", "pub_2", "pub_3"]);
    assert.deepEqual(ids([support, other], "org_b", "prof_1"), ["pub_3"]);
  });
});

test("daysBefore starts at midnight in the browser's time zone", () => {
  assert.deepEqual(daysBefore(new Date(2027, 0, 3, 15, 30), 7), new Date(2026, 11, 27));
});
