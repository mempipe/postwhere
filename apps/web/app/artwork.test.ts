import assert from "node:assert/strict";
import test from "node:test";
import { artwork, profileFor, displayProfiles, withAvatar } from "./artwork.ts";

const profiles = [
  { id: "one", name: "Studio", channel_ids: ["a", "c"] },
  { id: "two", name: "Studio", channel_ids: ["b", "c"] },
];

test("identify by selected channels, independent of order and duplicate names", () => {
  assert.equal(profileFor(profiles, ["b"])?.id, "two");
  assert.equal(profileFor(profiles.toReversed(), ["a", "c"])?.id, "one");
  for (const channels of [[], ["c"], ["a", "b"], ["missing"]]) {
    assert.equal(profileFor(profiles, channels), undefined);
  }
});

test("read only local artwork from either Auth metadata format", () => {
  const metadata = {
    artwork: {
      one: { file: "studio.svg" },
      post: { file: "poster.png", fit: "contain" },
      two: { file: "../secret.jpg" },
      remote: { file: "https://example.org/a.png" },
      broken: null,
    },
  };
  for (const value of [metadata, JSON.stringify(metadata)]) {
    assert.deepEqual(artwork(value), {
      one: { file: "studio.svg" },
      post: { file: "poster.png", fit: "contain" },
    });
  }
  for (const value of [undefined, null, "{", { artwork: false }])
    assert.deepEqual(artwork(value), {});
});

test("configured profile positions affect display only, leaving the channel list in API order", () => {
  const files = artwork({ artwork: { two: { file: "portrait.jpg", order: 1 } } });
  assert.deepEqual(displayProfiles(profiles, files), [profiles[1], profiles[0]]);
  assert.deepEqual(displayProfiles(profiles, {}), profiles);
  assert.equal(profiles[0].id, "one");
});

test("save and remove a thumbnail without replacing other organization metadata", () => {
  const original = {
    other: 42,
    artwork: { prof_a: { file: "brand.svg", order: 2 }, cnt_a: { file: "art.png" } },
  };
  const jpeg = "data:image/jpeg;base64,YWJj";
  const next = withAvatar(JSON.stringify(original), "prof_a", jpeg);
  assert.deepEqual(artwork(next).prof_a, { file: jpeg, order: 2 });
  assert.deepEqual(withAvatar(next, "prof_a", null), original);
  assert.deepEqual(
    artwork({
      avatars: { prof_a: "https://example.org/user.jpg", prof_b: "data:image/svg+xml;base64,YWJj" },
    }),
    {},
  );
  assert.throws(() => withAvatar("{", "prof_a", jpeg));
  assert.throws(() => withAvatar({ avatars: "bad" }, "prof_a", jpeg));
  assert.deepEqual(artwork(withAvatar(null, "prof_b", jpeg)).prof_b, { file: jpeg });
});
