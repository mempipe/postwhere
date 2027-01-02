import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { Answer } from "./api.ts";
import type { Publication, PublicationState, Reminder } from "./publishing.ts";
import {
  answered,
  changed,
  daysBefore,
  listed,
  loadSchedule,
  remindersChanged,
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
    tags: [],
    revision: 1,
  };
}

function reminder(id: string, planned_at: string, organization_id = "org_a"): Reminder {
  return {
    id,
    organization_id,
    network: "Reddit",
    account: "u/acme",
    body: "x",
    planned_at,
    state: "waiting",
    content_id: "cnt_01",
    tags: [],
    revision: 1,
  };
}

const from = new Date("2026-12-22T00:00:00Z");

function schedule(publications: Publication[] = [], reminders: Reminder[] = []): Schedule {
  return {
    publications,
    reminders,
    list: {
      channels: [],
      profiles: [],
      threads_redirect: false,
      linkedin_profiles: false,
      linkedin_pages: false,
    },
    from,
  };
}

function part(id: string, publications: Publication[] = [], seen = 1): Part {
  return { organization: { id, name: id }, schedule: schedule(publications), failed: false, seen };
}

const a = part("org_a", [publication("pub_1", "scheduled", "2026-12-29T10:00:00Z")]);
const b = part("org_b", [publication("pub_2", "scheduled", "2026-12-29T11:00:00Z", "org_b")]);

describe("loadSchedule", () => {
  const ORG_A = "/v1/orgs/org_a";
  /** API's answers by path, or by path and query where a test tells them apart. */
  function serve(answers: Record<string, unknown>) {
    const requests: string[] = [];
    const api = async <T>(path: string) => {
      requests.push(path);
      const answer = answers[path] ?? answers[path.split("?")[0]];
      if (!answer) throw new Error(`No answer for ${path}`);
      return answer as T;
    };
    return { requests, api };
  }
  const page = (...publications: Publication[]) => ({ publications, next_cursor: null });
  const { list } = schedule();
  const old = "2026-12-01T10:00:00Z";
  const unknown = publication("pub_1", "outcome_unknown", old);
  const settled = publication("pub_1", "failed", old);
  const beside = publication("pub_3", "published", old);
  const late = reminder("rem_1", old);

  test("keeps what it has shown unfinished once that leaves API's list", async () => {
    const waited = new Map([["pub_9", publication("pub_9", "scheduled", old, "org_b")]]);
    const before = serve({
      [`${ORG_A}/publications`]: page(
        unknown,
        publication("pub_2", "published", "2026-12-28T10:00:00Z"),
        beside,
      ),
      [`${ORG_A}/channels`]: list,
      [`${ORG_A}/reminders`]: { reminders: [], next_cursor: null },
    });
    await loadSchedule(before.api, "org_a", from, waited);
    assert.deepEqual(before.requests, [
      `${ORG_A}/publications?history_from=2026-12-22T00%3A00%3A00.000Z`,
      `${ORG_A}/channels`,
      `${ORG_A}/reminders`,
    ]);

    // One request for what one content made, and none for another organization's.
    const after = serve({
      [`${ORG_A}/publications`]: page(),
      [`${ORG_A}/publications?content_id=cnt_1`]: page(settled, beside),
      [`${ORG_A}/channels`]: list,
      [`${ORG_A}/reminders`]: { reminders: [late], next_cursor: null },
    });
    const loaded = await loadSchedule(after.api, "org_a", from, waited);
    assert.deepEqual(loaded, { publications: [settled, beside], reminders: [late], list, from });
    assert.equal(after.requests.length, 4);
  });
});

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

  test("marks a schedule that did not load, and keeps what it showed", () => {
    for (const answer of [
      down,
      { kind: "refused", status: 401, code: "unauthorized" } as const,
      // Access lost since Auth listed the organizations. The next list drops it.
      { kind: "refused", status: 404, code: "not_found" } as const,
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

test("remindersChanged changes one organization's reminders alone", () => {
  const due = reminder("rem_1", "2026-12-01T09:00:00Z");
  const parts = remindersChanged([a, b], "org_a", () => [due], 5);
  assert.deepEqual(parts, [{ ...a, schedule: { ...a.schedule!, reminders: [due] }, seen: 5 }, b]);
});

test("daysBefore starts at midnight in the browser's time zone", () => {
  assert.deepEqual(daysBefore(new Date(2027, 0, 3, 15, 30), 7), new Date(2026, 11, 27));
});
