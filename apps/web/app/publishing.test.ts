import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  Submitter,
  approvalTooLate,
  chronological,
  describeDraft,
  describeState,
  channelsIn,
  draftChannels,
  draftRequest,
  editRequest,
  fixFor,
  formatTime,
  loadAll,
  loadThrough,
  localTime,
  merged,
  nextApprovalDeadline,
  newIdempotencyKey,
  openDraft,
  plannedAt,
  postAddress,
  problemOf,
  publicationRequest,
  recordRequest,
  reminderEdit,
  retagged,
  retryRequest,
  schedulerWarning,
  submitLabel,
  tagChange,
  tagsOf,
  withPlace,
  withProfile,
  type Draft,
  type ManualRecord,
  type Page,
  type Place,
  type Publication,
  type Reminder,
  type SavedDraft,
  type Sent,
} from "./publishing.ts";

// Node reads TZ again whenever it changes, so the zone tests see a fixed zone
// whatever the machine's.
process.env.TZ = "America/New_York";

function publication(fields: Partial<Publication> = {}): Publication {
  return {
    id: "pub_01",
    organization_id: "org_01",
    channel_id: "chn_01",
    content_id: "cnt_01",
    body: "Hello",
    state: "scheduled",
    planned_at: "2026-11-18T10:00:00Z",
    tolerance_seconds: 1800,
    deadline: "2026-11-18T10:30:00Z",
    remote_id: null,
    remote_url: null,
    tags: [],
    revision: 1,
    ...fields,
  };
}

const created = publication();

const NO_TAGS = { names: [], typed: "" };

describe("newIdempotencyKey", () => {
  test("holds 128 random bits in the 22 base64url characters API accepts", () => {
    const key = newIdempotencyKey();
    assert.match(key, /^[A-Za-z0-9_-]{22}$/);
    assert.notEqual(newIdempotencyKey(), key);
  });
});

describe("Submitter", () => {
  const request = { body: "Hello", publications: [{ channel_id: "chn_01" }] };

  function recorder(answers: Sent[]) {
    const calls: { key: string; request: object }[] = [];
    const send = async (key: string, sent: object): Promise<Sent> => {
      calls.push({ key, request: sent });
      const answer = answers.shift();
      if (!answer) throw new Error("no answer left");
      return answer;
    };
    return { calls, send };
  }

  test("a second submit while the first is unanswered sends nothing", async () => {
    let answer!: (sent: Sent) => void;
    const calls: string[] = [];
    const submitter = new Submitter(
      (key) =>
        new Promise<Sent>((resolve) => {
          calls.push(key);
          answer = resolve;
        }),
    );
    const first = submitter.submit(request);
    const second = submitter.submit(request);
    assert.equal(calls.length, 1);
    answer({ kind: "created", publications: [created], reminders: [] });
    assert.deepEqual(await first, { kind: "created", publications: [created], reminders: [] });
    assert.equal(await second, null);
  });

  test("an unconfirmed submission is sent again with its key and its first request", async () => {
    const { calls, send } = recorder([
      { kind: "unconfirmed", reason: "Failed to fetch" },
      { kind: "created", publications: [created], reminders: [] },
    ]);
    const submitter = new Submitter(send);
    await submitter.submit(request);
    assert.deepEqual(submitter.unconfirmed, request);
    await submitter.submit({ ...request, body: "Edited meanwhile" });
    assert.equal(calls[1].key, calls[0].key);
    assert.deepEqual(calls[1].request, request);
    assert.equal(submitter.unconfirmed, null);
  });

  test("a refused submission created nothing, so the next one takes a new key", async () => {
    const { calls, send } = recorder([
      { kind: "refused", status: 422, code: "invalid_body" },
      { kind: "created", publications: [created], reminders: [] },
    ]);
    const submitter = new Submitter(send);
    await submitter.submit(request);
    assert.equal(submitter.unconfirmed, null);
    await submitter.submit(request);
    assert.notEqual(calls[1].key, calls[0].key);
  });

  test("a refused resend stays unconfirmed, because the first send may have created it", async () => {
    const { calls, send } = recorder([
      { kind: "unconfirmed", reason: "Failed to fetch" },
      { kind: "refused", status: 401, code: "unauthorized" },
      { kind: "created", publications: [created], reminders: [] },
    ]);
    const submitter = new Submitter(send);
    await submitter.submit(request);
    const refused = await submitter.submit(request);
    assert.equal(refused?.kind, "refused");
    assert.deepEqual(submitter.unconfirmed, request);
    await submitter.submit(request);
    assert.equal(calls[2].key, calls[0].key);
  });

  test("a created publication ends its key, so the next submission is a new publication", async () => {
    const { calls, send } = recorder([
      { kind: "created", publications: [created], reminders: [] },
      { kind: "created", publications: [created], reminders: [] },
    ]);
    const submitter = new Submitter(send);
    await submitter.submit(request);
    await submitter.submit(request);
    assert.notEqual(calls[1].key, calls[0].key);
  });

  test("discarding an unconfirmed submission lets the next one start over", async () => {
    const { calls, send } = recorder([
      { kind: "unconfirmed", reason: "Failed to fetch" },
      { kind: "created", publications: [created], reminders: [] },
    ]);
    const submitter = new Submitter(send);
    await submitter.submit(request);
    submitter.discard();
    assert.equal(submitter.unconfirmed, null);
    await submitter.submit({ ...request, body: "Another" });
    assert.notEqual(calls[1].key, calls[0].key);
    assert.deepEqual(calls[1].request, { ...request, body: "Another" });
  });
});

describe("plannedAt", () => {
  const now = new Date("2026-11-18T12:00:00Z");

  test("reads the browser's local time and sends it in UTC", () => {
    assert.deepEqual(plannedAt("2026-11-18T09:30", now), {
      plannedAt: "2026-11-18T14:30:00.000Z",
    });
  });

  test("moves a time skipped by the clock change forward, as the browser does", () => {
    // 2:30 does not exist on 2026-03-08 in New York; 3:30 EDT follows 1:59 EST.
    assert.deepEqual(plannedAt("2026-03-08T02:30", new Date("2026-01-01T00:00:00Z")), {
      plannedAt: "2026-03-08T07:30:00.000Z",
    });
  });

  test("takes the first of a time the clock change repeats", () => {
    assert.deepEqual(plannedAt("2026-11-01T01:30", new Date("2026-10-01T00:00:00Z")), {
      plannedAt: "2026-11-01T05:30:00.000Z",
    });
  });

  test("refuses an empty, unreadable, past, or out-of-range time", () => {
    for (const local of ["", "soon", "2026-11-18T07:00", "2026-11-18T06:59", "10000-01-01T00:00"]) {
      assert.ok("problem" in plannedAt(local, now), local);
    }
  });
});

describe("chronological", () => {
  test("puts the latest planned time first, and the newer of two at one time", () => {
    const list = chronological([
      publication({ id: "pub_01", planned_at: "2026-11-18T10:00:00Z" }),
      publication({ id: "pub_03", planned_at: "2026-11-20T10:00:00Z" }),
      publication({ id: "pub_02", planned_at: "2026-11-18T10:00:00Z" }),
      publication({ id: "pub_04", planned_at: "2026-11-17T10:00:00Z" }),
    ]);
    assert.deepEqual(
      list.map((item) => item.id),
      ["pub_03", "pub_02", "pub_01", "pub_04"],
    );
  });

  test("places a recorded post by when it went live", () => {
    const record: ManualRecord = {
      id: "rec_01",
      network: "Reddit",
      account: "u/acme",
      body: "Hello",
      published_at: "2026-11-19T10:00:00Z",
      remote_url: "https://www.reddit.com/r/acme/comments/1",
      reported_by: "usr_01",
      content_id: "cnt_01",
      tags: [],
    };
    const list = chronological([
      record,
      publication({ id: "pub_01", planned_at: "2026-11-18T10:00:00Z" }),
      publication({ id: "pub_02", planned_at: "2026-11-20T10:00:00Z" }),
    ]);
    assert.deepEqual(
      list.map((item) => item.id),
      ["pub_02", "rec_01", "pub_01"],
    );
  });

  test("places a reminder by its planned time", () => {
    const reminder: Reminder = {
      id: "rem_01",
      organization_id: "org_01",
      network: "Reddit",
      account: "u/acme",
      body: "Hello",
      planned_at: "2026-11-19T10:00:00Z",
      state: "waiting",
      content_id: "cnt_01",
      tags: [],
      revision: 1,
    };
    const list = chronological([
      reminder,
      publication({ id: "pub_01", planned_at: "2026-11-18T10:00:00Z" }),
      publication({ id: "pub_02", planned_at: "2026-11-20T10:00:00Z" }),
    ]);
    assert.deepEqual(
      list.map((item) => item.id),
      ["pub_02", "rem_01", "pub_01"],
    );
  });
});

describe("loadThrough", () => {
  // API's list: newest id first, `id < cursor`, here two to a page.
  function api(ids: string[]) {
    const requests: (string | null)[] = [];
    const fetchPage = async (cursor: string | null): Promise<Page> => {
      requests.push(cursor);
      const rest = ids.filter((id) => cursor === null || id < cursor);
      const page = rest.slice(0, 2);
      return {
        publications: page.map((id) => publication({ id })),
        next_cursor: rest.length > 2 ? page[page.length - 1] : null,
      };
    };
    return { requests, fetchPage };
  }
  const ids = ["pub_06", "pub_05", "pub_04", "pub_03", "pub_02", "pub_01"];

  test("loads only the first page before anything older is shown", async () => {
    const { requests, fetchPage } = api(ids);
    const loaded = await loadThrough(fetchPage, undefined);
    assert.deepEqual(requests, [null]);
    assert.deepEqual(
      loaded.publications.map((item) => item.id),
      ["pub_06", "pub_05"],
    );
    assert.equal(loaded.older, "pub_05");
  });

  test("reloads every page already shown, even after newer publications push them down", async () => {
    const { requests, fetchPage } = api(["pub_08", "pub_07", ...ids]);
    const loaded = await loadThrough(fetchPage, "pub_03");
    assert.deepEqual(requests, [null, "pub_07", "pub_05"]);
    assert.deepEqual(
      loaded.publications.map((item) => item.id),
      ["pub_08", "pub_07", "pub_06", "pub_05", "pub_04", "pub_03"],
    );
    assert.equal(loaded.older, "pub_03");
  });

  test("stops at the oldest page shown, and reloads to the end once every page was shown", async () => {
    const shown = api(ids);
    assert.equal((await loadThrough(shown.fetchPage, "pub_03")).older, "pub_03");
    assert.deepEqual(shown.requests, [null, "pub_05"]);
    const everything = api(ids);
    assert.equal((await loadThrough(everything.fetchPage, null)).publications.length, 6);
    assert.deepEqual(everything.requests, [null, "pub_05", "pub_03"]);
  });
});

describe("merged", () => {
  test("replaces what was loaded with the newer answer, and keeps older pages", () => {
    const loaded = [
      publication({ id: "pub_02", state: "scheduled" }),
      publication({ id: "pub_01", state: "published" }),
    ];
    const fresh = [
      publication({ id: "pub_03" }),
      publication({ id: "pub_02", state: "outcome_unknown" }),
    ];
    const result = merged(loaded, fresh);
    assert.deepEqual(
      result.map((item) => [item.id, item.state]),
      [
        ["pub_03", "scheduled"],
        ["pub_02", "outcome_unknown"],
        ["pub_01", "published"],
      ],
    );
  });
});

describe("describeState", () => {
  const now = new Date("2026-11-18T12:00:00Z");

  test("never reports an unknown outcome as failed or published", () => {
    const view = describeState(publication({ state: "outcome_unknown" }), now, "@stan on Threads");
    assert.equal(view.label, "Outcome unknown");
    assert.equal(view.tone, "unknown");
    assert.match(view.detail ?? "", /may be on @stan on Threads/);
    assert.match(view.detail ?? "", /will not send it again/);
    assert.equal(view.cancellable, false);
  });

  const STATES = [
    "awaiting_approval",
    "scheduled",
    "preparing",
    "publishing",
    "published",
    "failed",
    "outcome_unknown",
    "cancelled",
  ] as const;

  test("offers cancel only before the post may have been sent", () => {
    const cancellable = (state: Publication["state"]) =>
      describeState(publication({ state, planned_at: "2026-11-19T00:00:00Z" }), now).cancellable;
    assert.deepEqual(STATES.filter(cancellable), ["awaiting_approval", "scheduled", "preparing"]);
  });

  test("offers approval only while a publication awaits it", () => {
    const approvable = (state: Publication["state"]) =>
      describeState(publication({ state, deadline: "2026-11-19T00:30:00Z" }), now).approvable;
    assert.deepEqual(STATES.filter(approvable), ["awaiting_approval"]);
  });

  test("only the next live approval needs to wake an open view", () => {
    const waiting = (ms: number) =>
      publication({
        state: "awaiting_approval",
        deadline: new Date(now.getTime() + ms).toISOString(),
      });
    const items = [
      waiting(20),
      waiting(-1),
      waiting(10),
      { ...waiting(5), state: "scheduled" as const },
    ];
    assert.equal(nextApprovalDeadline(items, now), now.getTime() + 10);
    assert.equal(nextApprovalDeadline(items, new Date(now.getTime() + 10)), now.getTime() + 20);
    assert.equal(nextApprovalDeadline(items, new Date(now.getTime() + 20)), undefined);
  });

  test("shows an expired approval from its deadline until rescheduled", () => {
    const waiting = publication({ state: "awaiting_approval", deadline: now.toISOString() });
    const before = describeState(waiting, new Date(now.getTime() - 1));
    assert.equal(before.label, "Awaiting approval");
    assert.equal(before.tone, "waiting");
    assert.equal(before.approvable, true);

    for (const time of [now, new Date(now.getTime() + 1)]) {
      const view = describeState(waiting, time);
      assert.equal(view.label, "Expired");
      assert.equal(view.tone, "failed");
      assert.equal(view.approvable, false);
      assert.equal(view.cancellable, true);
    }

    const moved = describeState({ ...waiting, deadline: "2026-11-19T12:00:00Z" }, now);
    assert.equal(moved.label, before.label);
    assert.equal(moved.tone, before.tone);
    assert.equal(moved.approvable, true);
  });

  test("says an agent's publication goes out only once approved", () => {
    const view = describeState(
      publication({
        state: "awaiting_approval",
        planned_at: "2026-11-19T00:00:00Z",
        deadline: "2026-11-19T00:30:00Z",
      }),
      now,
    );
    assert.equal(view.label, "Awaiting approval");
    assert.match(view.detail ?? "", /only after/);
  });

  test("says an agent's publication past its time goes out only if it starts by its deadline", () => {
    const view = describeState(
      publication({
        state: "awaiting_approval",
        planned_at: "2026-11-18T11:50:00Z",
        deadline: "2026-11-18T12:20:00Z",
      }),
      now,
    );
    assert.match(view.detail ?? "", /if it starts by/);
  });

  test("calls an approval too late once the deadline has passed", () => {
    const waiting = publication({ state: "awaiting_approval", deadline: "2026-11-18T12:00:00Z" });
    assert.equal(approvalTooLate(waiting, new Date("2026-11-18T11:59:59Z")), false);
    assert.equal(approvalTooLate(waiting, new Date("2026-11-18T12:00:00Z")), true);
  });

  test("warns that approving a publication past its deadline does not post it", () => {
    const view = describeState(
      publication({
        state: "awaiting_approval",
        planned_at: "2026-11-18T11:00:00Z",
        deadline: "2026-11-18T11:30:00Z",
      }),
      now,
    );
    assert.match(view.detail ?? "", /can no longer be approved/);
  });

  test("says a scheduled publication past its time is waiting, and until when", () => {
    const view = describeState(
      publication({ planned_at: "2026-11-18T11:59:00Z", deadline: "2026-11-18T12:29:00Z" }),
      now,
    );
    assert.equal(view.label, "Scheduled");
    assert.match(view.detail ?? "", /Waiting to start/);
  });
});

describe("problemOf", () => {
  test("explains a refused text or time", () => {
    assert.match(problemOf({ kind: "refused", status: 422, code: "invalid_body" }), /text/);
  });

  test("tells an operator whose action lost the race that the list shows the current state", () => {
    assert.match(
      problemOf({ kind: "refused", status: 409, code: "state_conflict" }),
      /list shows it as it is now/,
    );
  });

  test("never calls an unanswered request done", () => {
    const message = problemOf({ kind: "unconfirmed", reason: "Failed to fetch" });
    assert.match(message, /not confirm/);
    assert.match(message, /Failed to fetch/);
  });
});

describe("schedulerWarning", () => {
  test("says nothing while the scheduler runs", () => {
    assert.equal(
      schedulerWarning({ last_completed_at: "2026-11-22T15:00:00Z", stalled: false }),
      null,
    );
  });

  test("names the last completed check of a stalled scheduler", () => {
    const warning = schedulerWarning({ last_completed_at: "2026-11-22T15:00:00Z", stalled: true });
    assert.ok(
      warning?.startsWith(
        `Postwhere's scheduler has not finished a check for due work since ${formatTime("2026-11-22T15:00:00Z")}.`,
      ),
    );
  });

  // A stall means only that no check finished in time, per 00003 D10. Worker
  // may still be running, and a check can send one run and fail on the next.
  test("says scheduled publications may not go out, and where to look", () => {
    const warning = schedulerWarning({ last_completed_at: "2026-11-22T15:00:00Z", stalled: true });
    assert.match(warning ?? "", /Scheduled publications may not go out\./);
    assert.match(warning ?? "", /Check that Worker and Restate are running/);
    assert.match(warning ?? "", /"a poller tick failed"/);
  });

  test("says when the scheduler has never finished a check", () => {
    const warning = schedulerWarning({ last_completed_at: null, stalled: true });
    assert.match(
      warning ?? "",
      /^Postwhere's scheduler has not finished a check for due work yet\./,
    );
  });
});

describe("draftChannels", () => {
  const a = { id: "chn_a", status: "active" };
  const b = { id: "chn_b", status: "active" };
  const lost = { ...a, status: "access_revoked" };
  const onlyB = { channel_ids: ["chn_b"] };

  test("picks the only channel there is, until the operator picks", () => {
    assert.deepEqual(draftChannels([a], undefined, null).targets, [a]);
    assert.deepEqual(draftChannels([lost, b], undefined, null).targets, [b]);
    assert.deepEqual(draftChannels([a, b], onlyB, null).targets, [b]);
    assert.deepEqual(draftChannels([], undefined, null).targets, []);
    assert.deepEqual(draftChannels([a], undefined, []).targets, [], "unticked, it stays so");
  });

  test("chooses none of several for the operator", () => {
    assert.deepEqual(draftChannels([a, b], undefined, null).targets, []);
    assert.deepEqual(draftChannels([a, b], undefined, ["chn_b"]).targets, [b]);
    assert.deepEqual(
      draftChannels([a, b], undefined, ["chn_b", "chn_a"]).targets,
      [a, b],
      "in the list's order",
    );
  });

  test("offers the channels that can publish, from the chosen profile", () => {
    assert.deepEqual(draftChannels([lost, b], undefined, null).shown, [b]);
    assert.deepEqual(draftChannels([a, b], onlyB, null).shown, [b]);
  });

  test("keeps a chosen channel that can no longer be used", () => {
    const revoked = draftChannels([lost, b], undefined, ["chn_a", "chn_b"]);
    assert.deepEqual(revoked.targets, [lost, b]);
    assert.deepEqual(revoked.usable, [b]);
    const regrouped = draftChannels([a, b], onlyB, ["chn_a", "chn_b"]);
    assert.deepEqual(regrouped.shown, [a, b]);
    assert.deepEqual(regrouped.targets, [a, b]);
    assert.deepEqual(regrouped.usable, [b]);
  });
});

describe("publicationRequest", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  const help = { id: "chn_help", name: "@help on Threads" };
  const news = { id: "chn_news", name: "@news on Mastodon" };
  const draft: Draft = {
    picked: [],
    body: "News",
    timing: { when: "now", local: "" },
    bodies: {},
    timings: {},
    byHand: false,
    places: [],
    tags: NO_TAGS,
  };
  const later = (local: string) => ({ when: "later" as const, local });

  test("gives every channel the shared text and time", () => {
    assert.deepEqual(publicationRequest(draft, [help, news], now), {
      request: {
        body: "News",
        publications: [{ channel_id: "chn_help" }, { channel_id: "chn_news" }],
        tags: [],
      },
    });
    const planned_at = "2026-11-19T14:00:00.000Z";
    assert.deepEqual(
      publicationRequest({ ...draft, timing: later("2026-11-19T09:00") }, [help, news], now),
      {
        request: {
          body: "News",
          publications: [
            { channel_id: "chn_help", planned_at },
            { channel_id: "chn_news", planned_at },
          ],
          tags: [],
        },
      },
    );
  });

  test("changes the text or the time of one channel alone", () => {
    const own: Draft = {
      ...draft,
      timing: later("2026-11-19T09:00"),
      bodies: { chn_help: "Shorter" },
      timings: { chn_news: { when: "now", local: "" } },
    };
    assert.deepEqual(publicationRequest(own, [help, news], now), {
      request: {
        body: "News",
        publications: [
          { channel_id: "chn_help", body: "Shorter", planned_at: "2026-11-19T14:00:00.000Z" },
          { channel_id: "chn_news" },
        ],
        tags: [],
      },
    });
  });

  test("ignores what was written for a channel no longer chosen", () => {
    const own = { ...draft, bodies: { chn_news: " " }, timings: { chn_news: later("") } };
    assert.deepEqual(publicationRequest(own, [help], now), {
      request: { body: "News", publications: [{ channel_id: "chn_help" }], tags: [] },
    });
  });

  test("ignores a shared time that no chosen channel uses", () => {
    const own = { ...draft, timing: later(""), timings: { chn_help: draft.timing } };
    assert.deepEqual(publicationRequest(own, [help], now), {
      request: { body: "News", publications: [{ channel_id: "chn_help" }], tags: [] },
    });
  });

  test("says what is missing, and for which channel", () => {
    const problem = (changed: Partial<Draft>, channels = [help, news]) => {
      const read = publicationRequest({ ...draft, ...changed }, channels, now);
      return "problem" in read ? read.problem : null;
    };
    assert.match(problem({}, []) ?? "", /Choose at least one channel/);
    assert.match(problem({ body: " " }) ?? "", /^Write some text/);
    assert.match(problem({ timing: later("2026-11-17T09:00") }) ?? "", /^That time has passed/);
    assert.match(
      problem({ bodies: { chn_news: " " } }) ?? "",
      /^@news on Mastodon: Write some text/,
    );
    assert.match(
      problem({ timings: { chn_help: later("") } }) ?? "",
      /^@help on Threads: Choose a date/,
    );
  });
});

describe("posts to publish by hand", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  const help = { id: "chn_help", name: "@help on Threads" };
  const reddit: Place = { id: "place-1", network: "Reddit", account: "u/acme" };
  const tiktok: Place = { id: "place-2", network: "TikTok", account: "@acme" };
  const later = (local: string) => ({ when: "later" as const, local });
  const draft: Draft = {
    picked: [],
    body: "News",
    timing: later("2026-11-19T09:00"),
    bodies: { "place-1": "Hello, r/acme" },
    timings: { "place-2": { when: "now", local: "" } },
    byHand: true,
    tags: NO_TAGS,
    places: [reddit, tiktok],
  };
  const planned_at = "2026-11-19T14:00:00.000Z";

  test("follow the shared text and time until they have their own", () => {
    assert.deepEqual(publicationRequest(draft, [help], now), {
      request: {
        body: "News",
        publications: [{ channel_id: "chn_help", planned_at }],
        reminders: [
          { network: "Reddit", account: "u/acme", body: "Hello, r/acme", planned_at },
          { network: "TikTok", account: "@acme" },
        ],
        tags: [],
      },
    });
  });

  test("need no channel, and are left out while unticked", () => {
    const alone = publicationRequest(draft, [], now);
    assert.ok("request" in alone);
    assert.deepEqual(alone.request.publications, []);
    const unticked = { ...draft, byHand: false };
    assert.deepEqual(publicationRequest(unticked, [help], now), {
      request: { body: "News", publications: [{ channel_id: "chn_help", planned_at }], tags: [] },
    });
    assert.ok("problem" in publicationRequest(unticked, [], now));
  });

  test("say what is missing, and for which place", () => {
    const problem = (changed: Partial<Draft>) => {
      const read = publicationRequest({ ...draft, ...changed }, [help], now);
      return "problem" in read ? read.problem : "";
    };
    assert.match(problem({ places: [{ ...reddit, network: " " }] }), /which network/);
    assert.match(problem({ places: [{ ...reddit, account: "" }] }), /which account/);
    assert.match(problem({ bodies: { "place-1": " " } }), /^u\/acme on Reddit: Write some text/);
    assert.match(problem({ timings: { "place-2": later("") } }), /^@acme on TikTok: Choose a date/);
  });

  test("come back with a saved draft, even half filled in", () => {
    const half = { ...draft, places: [{ ...reddit, account: "" }, tiktok] };
    const read = draftRequest(half, []);
    assert.ok("request" in read);
    assert.deepEqual(read.request.channels, []);
    assert.deepEqual(read.request.reminders, [
      { network: "Reddit", account: "", body: "Hello, r/acme", timing: null },
      {
        network: "TikTok",
        account: "@acme",
        body: null,
        timing: { when: "now", planned_at: null },
      },
    ]);
    assert.deepEqual(openDraft(read.request), {
      ...half,
      timing: { ...draft.timing, exact: planned_at },
    });
    const unticked = draftRequest({ ...draft, byHand: false }, []);
    assert.ok("request" in unticked);
    assert.deepEqual([unticked.request.channels, unticked.request.reminders], [[], []]);
    assert.match(
      describeDraft(read.request, ["@help on Threads"]),
      /^@help on Threads, Reddit by hand, @acme on TikTok by hand · each at its own time$/,
    );
  });

  test("never share an id, so one place's text cannot pass to another", () => {
    const [, second] = withPlace(withPlace([]));
    assert.deepEqual(second, { id: "place-2", network: "", account: "" });
    assert.equal(withPlace([second])[1].id, "place-3");
  });

  test("are named on the button", () => {
    const timing = { timing: draft.timing, timings: {} };
    assert.equal(submitLabel(timing, [], [reddit]), "Add reminder");
    assert.equal(submitLabel(timing, [], [reddit, tiktok]), "Add 2 reminders");
    assert.equal(submitLabel(timing, [help], [reddit]), "Schedule, and add reminder");
  });
});

describe("reminderEdit", () => {
  const now = new Date("2026-11-18T12:00:00Z");

  test("sends only what the member touched, so a late reminder's text can change", () => {
    assert.deepEqual(reminderEdit({}, now), { edit: null });
    assert.deepEqual(reminderEdit({ body: "Shorter" }, now), { edit: { body: "Shorter" } });
    assert.deepEqual(
      reminderEdit({ network: "X", account: "@acme", local: "2026-11-19T09:00" }, now),
      { edit: { network: "X", account: "@acme", planned_at: "2026-11-19T14:00:00.000Z" } },
    );
  });

  test("says what cannot be saved", () => {
    for (const [touched, problem] of [
      [{ network: " " }, /which network/],
      [{ account: "" }, /which account/],
      [{ body: " " }, /^Write some text/],
      [{ local: "2026-11-17T09:00" }, /^That time has passed/],
    ] as const) {
      const read = reminderEdit(touched, now);
      assert.match("problem" in read ? read.problem : "", problem);
    }
  });
});

describe("submitLabel", () => {
  const now = { when: "now" as const, local: "" };
  const later = { when: "later" as const, local: "" };
  const a = { id: "chn_a" };
  const b = { id: "chn_b" };

  test("says whether anything goes out now", () => {
    assert.equal(submitLabel({ timing: now, timings: {} }, [a, b]), "Publish now");
    assert.equal(submitLabel({ timing: now, timings: { chn_a: later } }, [a]), "Schedule");
    assert.equal(
      submitLabel({ timing: now, timings: { chn_a: later } }, [a, b]),
      "Publish and schedule",
    );
  });

  test("follows the shared time until a channel is chosen", () => {
    assert.equal(submitLabel({ timing: later, timings: { chn_a: now } }, []), "Schedule");
    assert.equal(submitLabel({ timing: now, timings: {} }, []), "Publish now");
  });
});

describe("channelsIn", () => {
  const help = { id: "chn_help" };
  const shared = { id: "chn_shared" };
  const news = { id: "chn_news" };
  const all = [help, shared, news];
  const support = { channel_ids: ["chn_shared", "chn_help"] };
  const marketing = { channel_ids: ["chn_shared", "chn_news"] };

  test("shows only the chosen profile's channels, and every channel without one", () => {
    assert.deepEqual(channelsIn(all, support), [help, shared]);
    assert.deepEqual(channelsIn(all, marketing), [shared, news]);
    assert.deepEqual(channelsIn(all, { channel_ids: [] }), []);
    assert.deepEqual(channelsIn(all, undefined), all);
  });
});

describe("withProfile", () => {
  const help = { id: "prof_1", name: "Help" };
  const news = { id: "prof_2", name: "News" };

  test("shows a created, a renamed and a deleted profile, by name", () => {
    const events = { id: "prof_3", name: "Events" };
    const support = { id: "prof_1", name: "Support" };
    assert.deepEqual(withProfile([help, news], "prof_3", events), [events, help, news]);
    assert.deepEqual(withProfile([help, news], "prof_1", support), [news, support]);
    assert.deepEqual(withProfile([help, news], "prof_1", undefined), [news]);
    const second = { id: "prof_2", name: "Help" };
    assert.deepEqual(withProfile([help, second], "prof_1", help), [help, second], "one name");
  });
});

describe("fixFor", () => {
  test("offers what API allows in each state", () => {
    assert.equal(fixFor("awaiting_approval"), "change");
    assert.equal(fixFor("scheduled"), "change");
    assert.equal(fixFor("failed"), "retry");
    assert.equal(fixFor("outcome_unknown"), "settle");
    for (const state of ["preparing", "publishing", "published", "cancelled"] as const) {
      assert.equal(fixFor(state), null, state);
    }
  });
});

describe("localTime", () => {
  test("fills a time field that reads back as the same minute", () => {
    const now = new Date("2026-11-18T12:00:00Z");
    assert.equal(localTime("2026-11-19T14:05:00Z"), "2026-11-19T09:05");
    assert.deepEqual(plannedAt(localTime("2026-11-19T14:05:00Z"), now), {
      plannedAt: "2026-11-19T14:05:00.000Z",
    });
  });
});

describe("editRequest", () => {
  const now = new Date("2026-11-18T12:00:00Z");

  test("sends every field the member touched, and no other", () => {
    assert.deepEqual(editRequest({}, now), { edit: null });
    assert.deepEqual(editRequest({ body: "Better" }, now), { edit: { body: "Better" } });
    assert.deepEqual(editRequest({ local: "2026-11-19T09:00" }, now), {
      edit: { planned_at: "2026-11-19T14:00:00.000Z" },
    });
  });

  test("says what cannot be saved", () => {
    const problem = (touched: { body?: string; local?: string }) => {
      const read = editRequest(touched, now);
      return "problem" in read ? read.problem : null;
    };
    assert.match(problem({ body: " " }) ?? "", /^Write some text/);
    assert.match(problem({ local: "" }) ?? "", /^Choose a date and time/);
    assert.match(problem({ local: "2026-11-18T01:00" }) ?? "", /^That time has passed/);
  });
});

describe("retryRequest", () => {
  const now = new Date("2026-11-18T12:00:00Z");

  test("leaves the time to API's clock when it goes out now", () => {
    assert.deepEqual(retryRequest({ when: "now", local: "2026-11-17T09:00" }, now), { retry: {} });
  });

  test("takes a later time, and says why another cannot be used", () => {
    assert.deepEqual(retryRequest({ when: "later", local: "2026-11-19T09:00" }, now), {
      retry: { planned_at: "2026-11-19T14:00:00.000Z" },
    });
    const past = retryRequest({ when: "later", local: "2026-11-17T09:00" }, now);
    assert.match("problem" in past ? past.problem : "", /^That time has passed/);
  });
});

describe("postAddress", () => {
  test("takes an http or https link, and nothing a link would run", () => {
    assert.deepEqual(postAddress(" https://threads.example/@me/post/Ab1 "), {
      url: "https://threads.example/@me/post/Ab1",
    });
    for (const text of ["", "threads.example/@me/post/Ab1", "javascript:alert(1)", "17890"]) {
      assert.ok("problem" in postAddress(text), text);
    }
  });
});

describe("recordRequest", () => {
  const form = {
    network: "Reddit",
    account: "u/acme",
    body: "We are live!",
    local: "2026-11-20T09:30",
    link: " https://www.reddit.com/r/acme/comments/1 ",
  };
  const now = new Date("2026-11-20T14:30:00Z");

  test("reads the time in the browser's zone, up to the present minute", () => {
    assert.deepEqual(recordRequest(form, now), {
      request: {
        network: "Reddit",
        account: "u/acme",
        body: "We are live!",
        published_at: "2026-11-20T14:30:00.000Z",
        remote_url: "https://www.reddit.com/r/acme/comments/1",
      },
    });
  });

  test("says what is missing, and refuses a time still to come", () => {
    for (const [change, problem] of [
      [{ network: " " }, /network/],
      [{ account: "" }, /account/],
      [{ body: "\n" }, /what was published/],
      [{ local: "" }, /when the post went live/],
      [{ local: "2026-11-20T09:31" }, /not come yet/],
      [{ link: "reddit.com/r/acme" }, /link/],
    ] as const) {
      const read = recordRequest({ ...form, ...change }, now);
      assert.match("problem" in read ? read.problem : "", problem);
    }
  });
});

function savedDraft(fields: Partial<SavedDraft> = {}): SavedDraft {
  return {
    content_id: "cnt_01",
    body: "News",
    timing: { when: "now", planned_at: null },
    channels: [],
    reminders: [],
    tags: [],
    revision: 1,
    ...fields,
  };
}

describe("draftRequest", () => {
  const help = { id: "chn_help", name: "@help on Threads" };
  const news = { id: "chn_news", name: "@news on Mastodon" };
  const draft: Draft = {
    picked: ["chn_help", "chn_news"],
    body: "News",
    timing: { when: "now", local: "" },
    bodies: {},
    timings: {},
    byHand: false,
    places: [],
    tags: NO_TAGS,
  };

  test("saves text alone", () => {
    assert.deepEqual(draftRequest({ ...draft, picked: [] }, []), {
      request: {
        body: "News",
        timing: { when: "now", planned_at: null },
        channels: [],
        reminders: [],
        tags: [],
      },
    });
  });

  test("keeps what is shared apart from what a channel has of its own", () => {
    const own: Draft = {
      ...draft,
      timing: { when: "later", local: "2026-11-19T09:00" },
      bodies: { chn_help: "Shorter" },
      timings: { chn_news: { when: "now", local: "2026-11-19T09:00" } },
    };
    assert.deepEqual(draftRequest(own, [help, news]), {
      request: {
        body: "News",
        timing: { when: "later", planned_at: "2026-11-19T14:00:00.000Z" },
        channels: [
          { channel_id: "chn_help", chosen: true, body: "Shorter", timing: null },
          {
            channel_id: "chn_news",
            chosen: true,
            body: null,
            timing: { when: "now", planned_at: null },
          },
        ],
        reminders: [],
        tags: [],
      },
    });
  });

  test("keeps what was written for a channel that is left out", () => {
    const left: Draft = {
      ...draft,
      picked: ["chn_help"],
      bodies: { chn_news: "Its own", chn_blank: " " },
      timings: { chn_blank: { when: "later", local: "10000-01-01T09:00" } },
    };
    const read = draftRequest(left, [help]);
    assert.ok("request" in read);
    assert.deepEqual(read.request.channels, [
      { channel_id: "chn_help", chosen: true, body: null, timing: null },
      { channel_id: "chn_news", chosen: false, body: "Its own", timing: null },
    ]);
    const opened = openDraft(read.request);
    assert.deepEqual(opened.picked, ["chn_help"]);
    assert.deepEqual(opened.bodies, { chn_news: "Its own" });
  });

  test("accepts a time that is not chosen yet, or has passed", () => {
    const planned = (local: string) => {
      const read = draftRequest({ ...draft, timing: { when: "later", local } }, []);
      return "request" in read ? read.request.timing : read.problem;
    };
    assert.deepEqual(planned(""), { when: "later", planned_at: null });
    assert.deepEqual(planned("2020-01-01T09:00"), {
      when: "later",
      planned_at: "2020-01-01T14:00:00.000Z",
    });
    assert.match(planned("10000-01-01T09:00") as string, /up to 9999/);
  });

  test("says what is missing, and for which channel", () => {
    const problem = (changed: Partial<Draft>) => {
      const read = draftRequest({ ...draft, ...changed }, [help, news]);
      return "problem" in read ? read.problem : null;
    };
    assert.match(problem({ body: " " }) ?? "", /^Write some text to save/);
    assert.match(problem({ bodies: { chn_news: " " } }) ?? "", /^@news on Mastodon: Write/);
    const far = { chn_help: { when: "later" as const, local: "10000-01-01T09:00" } };
    assert.match(problem({ timings: far }) ?? "", /^@help on Threads: Choose a year/);
  });

  test("comes back the same once opened", () => {
    const written: Draft = {
      picked: ["chn_help", "chn_news"],
      body: "News",
      timing: { when: "later", local: "" },
      bodies: { chn_help: "Shorter" },
      timings: { chn_news: { when: "later", local: "2026-11-19T09:00" } },
      byHand: false,
      places: [],
      tags: NO_TAGS,
    };
    const read = draftRequest(written, [help, news]);
    assert.ok("request" in read);
    const planned_at = "2026-11-19T14:00:00.000Z";
    assert.deepEqual(openDraft(read.request), {
      ...written,
      timings: { chn_news: { when: "later", local: "2026-11-19T09:00", exact: planned_at } },
    });
  });

  // New York's clock repeats 01:30 that night, and the field shows no difference.
  test("keeps the saved time until the writer changes it", () => {
    const planned_at = "2027-11-07T06:30:00Z";
    const timing = { when: "later" as const, planned_at };
    const channels = [{ channel_id: "chn_help", chosen: true, body: null, timing }];
    const opened = openDraft({ body: "News", timing, channels, reminders: [], tags: [] });
    assert.equal(opened.timing.local, "2027-11-07T01:30");

    const read = draftRequest(opened, [help]);
    assert.ok("request" in read);
    assert.deepEqual(read.request, { body: "News", timing, channels, reminders: [], tags: [] });
    const sent = publicationRequest(opened, [help, news], new Date("2026-11-18T12:00:00Z"));
    assert.ok("request" in sent);
    for (const publication of sent.request.publications) {
      assert.equal(Date.parse(publication.planned_at ?? ""), Date.parse(planned_at));
    }
  });
});

describe("describeDraft", () => {
  const later = (planned_at: string | null) => ({ when: "later" as const, planned_at });
  const channel = (timing: SavedDraft["timing"] | null = null) => ({
    channel_id: "chn_01",
    chosen: true,
    body: null,
    timing,
  });
  const time = "2026-11-19T14:00:00Z";

  test("names the channels and the time planned", () => {
    assert.equal(describeDraft(savedDraft(), []), "No channel chosen yet");
    assert.equal(
      describeDraft(savedDraft({ timing: later(time), channels: [channel()] }), ["@a", "@b"]),
      `@a, @b · planned for ${formatTime(time)}`,
    );
    assert.equal(
      describeDraft(savedDraft({ timing: later(null) }), []),
      "No channel chosen yet · time not chosen yet",
    );
  });

  test("goes by the times the channels follow", () => {
    const own = savedDraft({ channels: [channel(later(time))] });
    assert.equal(describeDraft(own, ["@a"]), `@a · planned for ${formatTime(time)}`);
    const both = savedDraft({ channels: [channel(later(time)), channel()] });
    assert.equal(describeDraft(both, ["@a", "@b"]), "@a, @b · each at its own time");
    const left = savedDraft({ channels: [{ ...channel(later(time)), chosen: false }] });
    assert.equal(describeDraft(left, []), "No channel chosen yet");
  });
});

describe("loadAll", () => {
  test("loads every page", async () => {
    const pages: Record<string, { items: string[]; next_cursor: string | null }> = {
      "": { items: ["cnt_03"], next_cursor: "cnt_03" },
      cnt_03: { items: ["cnt_01"], next_cursor: null },
    };
    assert.deepEqual(await loadAll(async (cursor) => pages[cursor ?? ""]), ["cnt_03", "cnt_01"]);
  });
});

describe("tags", () => {
  test("count one that is typed and not added yet, and split at commas", () => {
    assert.deepEqual(tagsOf({ names: ["Tutorial"], typed: " Onboarding, , Launch " }), [
      "Tutorial",
      "Onboarding",
      "Launch",
    ]);
    assert.deepEqual(tagsOf({ names: ["Tutorial"], typed: "Tutorial" }), ["Tutorial"]);
  });

  test("change by what was added and taken off, never as a whole set", () => {
    const before = ["Onboarding", "Tutorial"];
    assert.deepEqual(tagChange(before, { names: ["Tutorial"], typed: "Launch" }), {
      add: ["Launch"],
      remove: ["Onboarding"],
    });
    assert.equal(tagChange(before, { names: ["Tutorial", "Onboarding"], typed: "" }), null);
  });

  test("show on everything made from the same content", () => {
    const items = [
      { id: 1, content_id: "cnt_01", tags: [] },
      { id: 2, content_id: "cnt_02", tags: ["Launch"] },
    ];
    assert.deepEqual(
      retagged(items, "cnt_01", ["Tutorial"]).map(({ tags }) => tags),
      [["Tutorial"], ["Launch"]],
    );
  });

  test("are saved with a draft, come back with it, and go out with a publication", () => {
    const channels = [{ id: "chn_news", name: "News" }];
    const tags = { names: ["Tutorial"], typed: "Launch" };
    const saved = draftRequest({ ...openDraft({ ...EMPTY_DRAFT, tags: [] }), tags }, channels);
    assert.ok("request" in saved);
    assert.deepEqual(saved.request.tags, ["Tutorial", "Launch"]);
    const opened = openDraft(saved.request);
    assert.deepEqual(opened.tags, { names: ["Tutorial", "Launch"], typed: "" });
    const sent = publicationRequest(opened, channels, new Date());
    assert.ok("request" in sent);
    assert.deepEqual(sent.request.tags, ["Tutorial", "Launch"]);
    const cleared = publicationRequest({ ...opened, tags: NO_TAGS }, channels, new Date());
    assert.ok("request" in cleared);
    assert.deepEqual(cleared.request.tags, [], "a draft's own tags would stay otherwise");
  });

  test("are sent with a recorded post, but not with one that finishes a reminder", () => {
    const post = {
      network: "Reddit",
      account: "u/acme",
      body: "Hi",
      local: "2026-01-01T09:00",
      link: "https://www.reddit.com/1",
    };
    const tagged = recordRequest({ ...post, tags: { names: [], typed: "Launch" } }, new Date());
    assert.ok("request" in tagged);
    assert.deepEqual(tagged.request.tags, ["Launch"]);
    const finishing = recordRequest(post, new Date());
    assert.ok("request" in finishing);
    assert.equal("tags" in finishing.request, false);
  });
});

const EMPTY_DRAFT = {
  body: "News",
  timing: { when: "now" as const, planned_at: null },
  channels: [],
  reminders: [],
};
