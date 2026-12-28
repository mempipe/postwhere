import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { Answer } from "../api.ts";
import type { Publication, PublicationState } from "../publishing.ts";
import { aroundNow, combined, daysBefore, narrowed, type Schedule } from "./schedules.ts";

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

function schedule(id: string, publications: Publication[] = []): Schedule {
  return {
    organization: { id, name: id },
    publications,
    list: { channels: [], profiles: [], threads_redirect: false },
    scheduler: { last_completed_at: null, stalled: false },
  };
}

const answered = (value: Schedule): Answer<Schedule> => ({ kind: "answered", value });
const lost: Answer<Schedule> = { kind: "refused", status: 404, code: "not_found" };
const down: Answer<Schedule> = { kind: "unconfirmed", reason: "down" };

describe("combined", () => {
  const a = schedule("org_a", [publication("pub_1", "scheduled", "2026-12-29T10:00:00Z")]);
  const b = schedule("org_b", [publication("pub_2", "scheduled", "2026-12-29T11:00:00Z", "org_b")]);

  test("leaves out an organization that is no longer listed", () => {
    assert.deepEqual(combined([a, b], [{ organization: a.organization, answer: answered(a) }]), {
      schedules: [a],
      failed: [],
    });
  });

  test("leaves out an organization API no longer finds, without naming it", () => {
    const answers = [
      { organization: a.organization, answer: answered(a) },
      { organization: b.organization, answer: lost },
    ];
    assert.deepEqual(combined([a, b], answers), { schedules: [a], failed: [] });
  });

  test("names a schedule that did not load, and shows the others", () => {
    const answers = [
      { organization: a.organization, answer: down },
      { organization: b.organization, answer: answered(b) },
    ];
    assert.deepEqual(combined([], answers), { schedules: [b], failed: ["org_a"] });
  });

  test("keeps what had loaded for a schedule that fails later", () => {
    const answers = [
      { organization: { id: "org_a", name: "Renamed" }, answer: down },
      {
        organization: b.organization,
        answer: { kind: "refused", status: 401, code: "unauthorized" } as const,
      },
    ];
    assert.deepEqual(combined([a, b], answers), {
      schedules: [{ ...a, organization: { id: "org_a", name: "Renamed" } }, b],
      failed: ["Renamed", "org_b"],
    });
  });
});

describe("aroundNow", () => {
  test("puts what can still go out first, soonest first, and the rest latest first", () => {
    const { ahead, earlier } = aroundNow([
      publication("pub_1", "published", "2026-12-27T10:00:00Z"),
      publication("pub_2", "scheduled", "2027-01-15T10:00:00Z"),
      publication("pub_3", "failed", "2026-12-28T10:00:00Z", "org_b"),
      publication("pub_4", "awaiting_approval", "2026-12-28T09:00:00Z", "org_b"),
      publication("pub_5", "scheduled", "2026-12-30T10:00:00Z", "org_b"),
      publication("pub_6", "cancelled", "2027-01-20T10:00:00Z"),
      publication("pub_7", "publishing", "2026-12-29T10:00:00Z"),
      publication("pub_8", "outcome_unknown", "2026-12-26T10:00:00Z"),
    ]);
    assert.deepEqual(
      ahead.map(({ id }) => id),
      ["pub_4", "pub_7", "pub_5", "pub_2"],
    );
    assert.deepEqual(
      earlier.map(({ id }) => id),
      ["pub_6", "pub_3", "pub_1", "pub_8"],
    );
  });
});

describe("narrowed", () => {
  const a = schedule("org_a", [
    publication("pub_1", "scheduled", "2026-12-29T10:00:00Z", "org_a", "chn_1"),
    publication("pub_2", "scheduled", "2026-12-29T11:00:00Z", "org_a", "chn_2"),
  ]);
  a.list.profiles = [{ id: "prf_1", name: "Support", channel_ids: ["chn_2"] }];
  const b = schedule("org_b", [publication("pub_3", "scheduled", "2026-12-29T12:00:00Z", "org_b")]);
  const ids = (organizationId: string, profileId: string) =>
    narrowed([a, b], organizationId, profileId).publications.map(({ id }) => id);

  test("shows every organization, one of them, or one of its profiles", () => {
    assert.deepEqual(ids("", ""), ["pub_1", "pub_2", "pub_3"]);
    assert.deepEqual(ids("org_a", ""), ["pub_1", "pub_2"]);
    assert.deepEqual(ids("org_a", "prf_1"), ["pub_2"]);
  });

  test("widens again when the organization or the profile is gone", () => {
    assert.deepEqual(ids("org_gone", "prf_1"), ["pub_1", "pub_2", "pub_3"]);
    assert.deepEqual(ids("org_b", "prf_1"), ["pub_3"]);
  });
});

test("daysBefore starts at midnight in the browser's time zone", () => {
  assert.deepEqual(daysBefore(new Date(2027, 0, 3, 15, 30), 7), new Date(2026, 11, 27));
});
