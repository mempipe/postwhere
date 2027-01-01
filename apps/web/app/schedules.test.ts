import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { Answer } from "../api.ts";
import type { Publication, PublicationState, Reminder } from "../publishing.ts";
import {
  answered,
  byProgress,
  deskItems,
  dateGroups,
  changed,
  daysBefore,
  listed,
  loadSchedule,
  narrowed,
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
    list: { channels: [], profiles: [], threads_redirect: false },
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
  /** API's answers by path, without the query, and the requests made. */
  function serve(answers: Record<string, unknown>) {
    const requests: string[] = [];
    const api = async <T>(path: string) => {
      requests.push(path);
      const answer = answers[path.split("?")[0]];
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
  const late = reminder("rem_1", old);

  test("keeps what it has shown unfinished once that leaves API's list", async () => {
    const waited = new Map([["pub_9", "org_b"]]);
    const before = serve({
      [`${ORG_A}/publications`]: page(unknown, publication("pub_2", "published", old)),
      [`${ORG_A}/channels`]: list,
      [`${ORG_A}/reminders`]: { reminders: [], next_cursor: null },
    });
    await loadSchedule(before.api, "org_a", from, waited);
    assert.deepEqual(before.requests, [
      `${ORG_A}/publications?history_from=2026-12-22T00%3A00%3A00.000Z`,
      `${ORG_A}/channels`,
      `${ORG_A}/reminders`,
    ]);

    // Nothing is asked about one that was finished, or another organization's.
    const after = serve({
      [`${ORG_A}/publications`]: page(),
      [`${ORG_A}/channels`]: list,
      [`${ORG_A}/reminders`]: { reminders: [late], next_cursor: null },
      [`${ORG_A}/publications/pub_1`]: settled,
    });
    const loaded = await loadSchedule(after.api, "org_a", from, waited);
    assert.deepEqual(loaded, { publications: [settled], reminders: [late], list, from });
    assert.equal(after.requests.length, 4);
    const today = await loadSchedule(after.api, "org_a", from);
    assert.deepEqual(today.publications, []);
    assert.equal(after.requests.length, 7);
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

describe("byProgress", () => {
  test("puts what is unfinished first, soonest first, and the rest latest first", () => {
    const { unfinished, finished } = byProgress(
      [
        publication("pub_1", "published", "2026-12-27T10:00:00Z"),
        publication("pub_2", "scheduled", "2027-01-15T10:00:00Z"),
        publication("pub_3", "failed", "2026-12-28T10:00:00Z", "org_b"),
        publication("pub_4", "awaiting_approval", "2026-12-28T09:00:00Z", "org_b"),
        publication("pub_5", "scheduled", "2026-12-30T10:00:00Z", "org_b"),
        publication("pub_6", "cancelled", "2026-12-26T10:00:00Z"),
        publication("pub_7", "publishing", "2026-12-29T10:00:00Z"),
        publication("pub_8", "outcome_unknown", "2026-12-01T10:00:00Z"),
        publication("pub_9", "preparing", "2026-12-29T10:01:00Z"),
      ],
      [reminder("rem_1", "2026-12-01T09:00:00Z"), reminder("rem_2", "2026-12-31T10:00:00Z")],
    );
    assert.deepEqual(
      unfinished.map(({ id }) => id),
      ["rem_1", "pub_8", "pub_4", "pub_7", "pub_9", "pub_5", "rem_2", "pub_2"],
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

  test("shows a reminder under any profile, but only in its organization", () => {
    const due = reminder("rem_1", "2026-12-01T09:00:00Z");
    const parts = remindersChanged([support, other], "org_a", () => [due], 5);
    assert.deepEqual(
      parts.map(({ seen }) => seen),
      [5, 1],
    );
    assert.deepEqual(narrowed(parts, "org_a", "prof_1").reminders, [due]);
    assert.deepEqual(narrowed(parts, "", "").reminders, [due]);
    assert.deepEqual(narrowed(parts, "org_b", "").reminders, []);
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

describe("Publishing desk", () => {
  const now = new Date("2027-01-01T12:00:00Z");
  const early = "2027-01-01T10:00:00Z";
  const later = "2027-01-02T10:00:00Z";
  test("prioritizes approvals, due reminders and unknown outcomes without hiding other scheduled work", () => {
    const review = publication("review", "awaiting_approval", later);
    const due = reminder("due", early);
    const next = reminder("later", later);
    const uncertain = publication("check", "outcome_unknown", early);
    const post = publication("post", "scheduled", later);
    const failed = publication("error", "failed", early);
    const { priorities, upcoming } = deskItems([uncertain, due, post, next, review], [failed], now);
    assert.deepEqual(priorities, [review, due, uncertain]);
    assert.deepEqual(upcoming, [post, next]);
  });
  test("counts overflow and puts expired approvals behind actionable work", () => {
    const expired = publication("expired", "awaiting_approval", now.toISOString());
    const approval = publication("now", "awaiting_approval", later);
    const due = reminder("due", early);
    const unknown = publication("check", "outcome_unknown", early);
    const failed = publication("error", "failed", early);
    const desk = deskItems([expired, due, unknown, approval], [failed], now);
    assert.deepEqual(desk.priorities, [approval, due, unknown]);
    assert.equal(desk.remaining, 2);
  });
  test("shows failed work but never treats published or cancelled as actionable", () => {
    const failed = publication("retry", "failed", early);
    assert.deepEqual(
      deskItems(
        [],
        [publication("done", "published", later), failed, publication("gone", "cancelled", later)],
        now,
      ).priorities,
      [failed],
    );
  });
  test("groups by local midnight and keeps the order of the source list", () => {
    const before = new Date(2027, 0, 1, 23, 59).toISOString();
    const after = new Date(2027, 0, 2, 0, 0).toISOString();
    const rows = [
      reminder("r", before),
      publication("p", "scheduled", before),
      reminder("next", after),
    ];
    assert.deepEqual(
      dateGroups(rows).map((group) => group.items),
      [rows.slice(0, 2), rows.slice(2)],
    );
  });
});

test("on a quiet desk, show only the latest three published records in schedule order", () => {
  const now = new Date("2027-01-01T12:00:00Z");
  const live = [1, 2, 3, 4].map((i) =>
    publication(String(i), "published", "2027-01-01T0" + i + ":00:00Z"),
  );
  const { finished } = byProgress(
    [...live, publication("cancel", "cancelled", now.toISOString())],
    [],
  );
  assert.deepEqual(deskItems([], finished, now).recent, [live[3], live[2], live[1]]);
  assert.deepEqual(
    deskItems([publication("review", "awaiting_approval", "2027-01-02T12:00:00Z")], finished, now)
      .recent,
    [],
  );
  assert.deepEqual(
    deskItems([], [publication("failed", "failed", now.toISOString()), ...finished], now).recent,
    [],
  );
});
