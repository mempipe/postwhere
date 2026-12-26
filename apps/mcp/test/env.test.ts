import assert from "node:assert/strict";
import { test } from "node:test";

import { readEnv } from "../src/env.ts";

const env = {
  POSTWHERE_API_KEY: "the-key",
  POSTWHERE_ORGANIZATION_ID: "org_1",
  POSTWHERE_AUTH_URL: "http://localhost:3001",
  POSTWHERE_API_URL: "https://api.example.test",
};

test("reads every variable", () => {
  assert.deepEqual(readEnv(env), {
    apiKey: "the-key",
    organizationId: "org_1",
    authUrl: "http://localhost:3001",
    apiUrl: "https://api.example.test",
  });
});

test("refuses a missing variable", () => {
  assert.throws(() => readEnv({ ...env, POSTWHERE_API_KEY: "" }), /POSTWHERE_API_KEY is not set/);
});

test("drops a trailing slash, so paths do not start with //", () => {
  const read = readEnv({
    ...env,
    POSTWHERE_AUTH_URL: "http://localhost:3001/",
    POSTWHERE_API_URL: "http://localhost:3002//",
  });

  assert.equal(read.authUrl, "http://localhost:3001");
  assert.equal(read.apiUrl, "http://localhost:3002");
});

test("refuses a URL without an http scheme", () => {
  assert.throws(
    () => readEnv({ ...env, POSTWHERE_API_URL: "localhost:3002" }),
    /POSTWHERE_API_URL must start with http:\/\/ or https:\/\//,
  );
});
