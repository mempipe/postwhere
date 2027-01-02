import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";

import { answer, callApi, tokenSource } from "./api.ts";
import { sendCreate, type Publication } from "./publishing.ts";
import { afterAnswer, parse, startWriting, submitting } from "./unsent.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const publication: Publication = {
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
};

/** API answers with `respond`. Records its requests. */
function serve(respond: (request: Request) => Response | Promise<Response>) {
  const requests: Request[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    return respond(request);
  };
  return requests;
}

const api = <T>(path: string, request?: Parameters<typeof callApi>[3]) =>
  callApi<T>(async () => "token", "http://api.test", path, request);

function truncated(status: number) {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"id":"pub_'));
      controller.error(new TypeError("network error"));
    },
  });
  return new Response(body, { status, headers: { "content-type": "application/json" } });
}

describe("answer", () => {
  test("a successful status whose body cannot be read is unconfirmed, not answered", async () => {
    for (const response of [
      () => new Response("<html>gateway</html>", { status: 201 }),
      () => truncated(201),
      () => new Response("null", { status: 201 }),
    ]) {
      serve(response);
      const sent = await answer(() => api("/v1/orgs/org_01/publications", { method: "POST" }));
      assert.equal(sent.kind, "unconfirmed");
    }
  });

  test("a 5xx or a failed connection is unconfirmed", async () => {
    serve(() => Response.json({ code: "internal" }, { status: 500 }));
    assert.equal((await answer(() => api("/v1/x"))).kind, "unconfirmed");
    serve(() => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(await answer(() => api("/v1/x")), {
      kind: "unconfirmed",
      reason: "Failed to fetch",
    });
  });

  test("a 4xx is refused with API's code", async () => {
    serve(() => Response.json({ code: "state_conflict" }, { status: 409 }));
    assert.deepEqual(await answer(() => api("/v1/x")), {
      kind: "refused",
      status: 409,
      code: "state_conflict",
    });
  });
});

describe("sendCreate", () => {
  test("sends the key as Idempotency-Key, and the request as JSON", async () => {
    const requests = serve(() => Response.json({ publications: [publication] }, { status: 201 }));
    const request = { body: "Hello", publications: [{ channel_id: "chn_01" }] };
    const sent = await sendCreate(api, "org_01")("k".repeat(22), request);
    assert.deepEqual(sent, { kind: "created", publications: [publication] });
    assert.equal(requests[0].url, "http://api.test/v1/orgs/org_01/publications/batch");
    assert.equal(requests[0].headers.get("idempotency-key"), "k".repeat(22));
    assert.equal(requests[0].headers.get("authorization"), "Bearer token");
    assert.deepEqual(await requests[0].json(), request);
  });

  test("after an unreadable answer to a committed create, sending again reuses the key and finds one publication", async () => {
    // API stores what a key created, as 00023 D1 says, and answers it again.
    const stored = new Map<string, Publication>();
    let reads = 0;
    const requests = serve((request) => {
      const key = request.headers.get("idempotency-key")!;
      if (!stored.has(key)) stored.set(key, { ...publication, id: `pub_0${stored.size + 1}` });
      reads += 1;
      return reads === 1
        ? truncated(201)
        : Response.json({ publications: [stored.get(key)] }, { status: 201 });
    });
    const send = sendCreate(api, "org_01");
    const request = { body: "Hello", publications: [{ channel_id: "chn_01" }] };

    const pending = submitting(startWriting(), request, "2027-01-02T00:00:00Z");
    const first = await send(pending.key, pending.sent!.request);
    assert.equal(first.kind, "unconfirmed");

    // A reload, or another window, reads the writing back from storage.
    const unsent = parse(JSON.stringify(afterAnswer(pending, first, false)))!;
    const again = submitting(unsent, { ...request, body: "Edited" }, "2027-01-02T00:01:00Z");
    const second = await send(again.key, again.sent!.request);
    assert.equal(second.kind, "created");
    assert.equal(
      requests[1].headers.get("idempotency-key"),
      requests[0].headers.get("idempotency-key"),
    );
    assert.equal(stored.size, 1);
  });
});

describe("tokenSource", () => {
  /** Auth issues numbered tokens that last 15 minutes, by a clock an hour behind. */
  function auth() {
    let count = 0;
    serve((request) => {
      assert.equal(request.url, "http://auth.test/api/auth/token");
      const iat = Math.floor(Date.now() / 1000) - 3600;
      const claims = btoa(JSON.stringify({ n: ++count, iat, exp: iat + 900 }));
      return Response.json({ token: `header.${claims}.signature` });
    });
    return { count: () => count, token: tokenSource("http://auth.test") };
  }

  test("asks Auth once for calls made together, and again a minute before the token ends", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
    const { count, token } = auth();
    const [first, second] = await Promise.all([token(), token()]);
    assert.equal(first, second);
    t.mock.timers.tick(14 * 60_000 - 1);
    assert.equal(await token(), first);
    assert.equal(count(), 1);
    t.mock.timers.tick(1);
    assert.notEqual(await token(), first);
    assert.equal(count(), 2);
  });

  test("asks again after Auth refused or could not be reached", async () => {
    const { count, token } = auth();
    const answers = globalThis.fetch;
    globalThis.fetch = async () => new Response(null, { status: 429 });
    await assert.rejects(token(), /Auth did not issue a token \(429\)/);
    globalThis.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    await assert.rejects(token(), /Failed to fetch/);
    globalThis.fetch = answers;
    await token();
    assert.equal(count(), 1);
  });
});
