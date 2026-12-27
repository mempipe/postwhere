# Plan 00008 — Threads delivery

The operator chose on 2026-11-29 to ship 00008 as two PRs, and on 2026-12-27 to add a third before the refresh:

1. **Connect and publish text** (#59). An operator connects a Threads account and publishes text to it. D1 to D7.
2. **Paste a token** (#89). An operator connects an account with a token from Meta's dashboard, with no Meta app in the settings and no HTTPS address. D8.
3. **Token refresh** (#60). Worker refreshes each token before its 60 days end, so a connected channel's access does not lapse. This is the intent's outcome that slice 1 leaves open.

## PR 1 — Connect and publish text

- [x] Migration: `threads_authorization`, `threads_channel` with the sealed token and its expiry, and `threads_container` by attempt. The `tauth` id prefix.
- [x] API: `Threads` client with Meta's addresses, or a local one for tests. Optional `THREADS_APP_ID` and `THREADS_APP_SECRET`, set together.
- [x] API: `POST …/channels/threads/authorizations` and `POST …/channels/threads`, answering `threads_not_configured` without an app. D3 and D4.
- [x] Run steps: `Adapter::prepare`, called in `preparing` before the commit claim, with `attempt_id` on `Commit`. D5.
- [x] `ThreadsAdapter`: the cap check, the container and its status in `prepare`, and `threads_publish` and the permalink in `commit`. D5 and D6.
- [x] Worker: `Providers` hands each step to the channel's provider's adapter.
- [x] Web: Connect Threads on the Channels card, and `/connect/threads`. The Mastodon page and this one share `FinishConnection`.
- [x] Web: the Publications card names the channel's account and provider: in the composer's channel picker, while publishing, when the outcome is unknown, and when a waiting publication's access is revoked. The last three used to name Mastodon.
- [x] `.env.example` and `compose.yaml`: the optional Meta app.
- [x] README: Connect a Threads account, with the Meta app, testers, the HTTPS requirement, the 60 days, and the cap.

### Verified

- `cargo test -p pipewhere-api --test threads_channels`, 6 tests, against a fake Threads in `tests/support/threads.rs`:
  - connecting makes an active channel named `@stan`, with the long-lived token sealed and expiring in 60 days;
  - connecting again reconnects the channel and answers 200, and another organization gets its own channel;
  - an authorization works once, and only in its organization;
  - a code Threads refuses connects nothing;
  - a code ending in `#_` connects;
  - without a Meta app, both endpoints answer 503 `threads_not_configured`.
- `cargo test -p pipewhere-api --test threads_publishing`, 16 tests, taking the steps Worker takes:
  - one step prepares and the next publishes, with the post's id and permalink;
  - a container that is processing for 2 checks still publishes;
  - a repeated preparing step checks the container it made, and makes no second one;
  - a profile at 250 posts fails with a reason naming the cap, and makes no container;
  - a container in `ERROR` fails before any publish;
  - a container still `IN_PROGRESS` after 10 seconds fails before any publish;
  - a token Threads stops accepting, at the commit or before preparing, fails and revokes the channel;
  - a 4xx publish fails with Threads' message;
  - a 5xx publish is `outcome_unknown`, and a later step does not publish again;
  - a publish with no answer within the limit is `outcome_unknown`;
  - a token sealed under another key: the preparation answers `Ready`, and the commit refuses after the claim, with no container and the channel still active (D5's reading of 00003 D4);
  - Threads unreachable while preparing fails, and posts nothing;
  - Threads unreachable at the commit fails, and posts nothing;
  - a container Threads refuses fails with its message, and nothing is published;
  - a publish answered 200 without an id is `outcome_unknown`;
  - a permalink that is not http or https is dropped, and the post keeps its id.
- `cargo test -p pipewhere-api --test publication_runs`: 4 new tests for the prepare stage. A pending preparation waits for the next step. A refused one fails the attempt without a commit. A publication past its deadline fails without preparing. A cancel during a preparation wins over its refusal.
- `cargo test -p pipewhere-api --lib`: the schema lists both endpoints and the `threads_not_configured` code.
- `cargo test --workspace`: every suite passes, including Worker's against Restate. Worker's upgrade test, `a_run_held_before_its_commit_continues_on_the_new_code`, now holds the run at the preparation's read of the channel. That read is the first to take the channel's lock since the commit claim stopped being first.
- `pnpm --filter @pipewhere/web typecheck` and `test`: clean, 43 tests. The outcome-unknown test checks that the state names the account it was given.
- `pnpm exec oxfmt` on the files this change touches. `pnpm fmt:check` still reports three specs from other pipelines, which `main` also fails.
- `cargo clippy --workspace --all-targets -- -D warnings` and `cargo fmt --check`: clean.

### Not verified

- The redirect against Meta, which needs Web on HTTPS: a tester approving the app, the authorize address at `threads.com`, and both token exchanges. PR 2's live check covers publishing, bearer tokens and `graph.threads.com`.
- The refusals and failures the fake copies from Meta's documentation. PR 2's live check saw only a refused token and two posts that went out.
- Web in a browser, by the builder. Review rendered the Channels card, the no-app message, the publication states and the composer against a local API with seeded channels. The `/connect/threads` round trip was not exercised.
- `Providers` has no test of its own. It is a two-way match on the provider, and each adapter's tests call that adapter directly.

## PR 2 — Paste a token

- [x] A real token answers `debug_token` about itself, with its expiry and permissions. D8 depends on it.
- [x] The operator approves D8.
- [x] API: `POST …/channels/threads/token`, sharing the save with the redirect. The `token_not_usable` code.
- [x] API: `threads_redirect` on the list of channels.
- [x] Web: the token form, and Connect Threads only when the redirect can work.
- [x] README: Connect a Threads account leads with the token.
- [x] A real token connects a channel and publishes one post, from `pnpm dev`.

### Tests

In `apps/api/tests/threads_channels.rs`, against the fake Threads, which gains `debug_token`:

- a pasted token makes an active channel, sealed, with the expiry Threads answered, with and without a Meta app;
- pasting for an account the organization links keeps the channel's id, whether the redirect or a token first connected it;
- a token Threads refuses, one without `threads_content_publish`, and one that expires within a day each connect nothing.

Elsewhere:

- a member and an API key cannot paste one, in `organization_roles.rs`;
- `threads_redirect` is true only with a Meta app and an HTTPS `WEB_URL` that is not `localhost`, as a unit test of the rule in `src/threads.rs`. No test sees the endpoint answer `true`;
- text moves to no other account by itself, in Web's `publishing.test.ts`.

### Verified

- The tests above, with `cargo test --workspace --locked --no-fail-fast`. `cargo clippy --workspace --all-targets -- -D warnings` and `cargo fmt --all --check` are clean.
- Web, with `pnpm --filter @postwhere/web typecheck` and `pnpm --filter @postwhere/web test`. No test covers the form itself.
- In Chrome, against `pnpm dev` without a Meta app: the page shows the token form and no Connect Threads. A made-up token went to the real Threads, which refused it with HTTP 400 and code 190. The page said that Threads does not accept the token, and no channel was connected.
- On 2026-12-27, from the same `pnpm dev`, a token from the User Token Generator connected a channel. The database held an expiry 60 days away and no started redirect. Two posts to that channel were published, each on its first attempt, in 8 and 9 seconds.
- In Chrome, on the running page, with the two channel answers faked in the tab: with `threads_redirect` true, the page shows both ways. Pasting a token on a page with no channels lists the account, and the composer offers it at once. Text already written stays with its account while others connect or lose access. When its own account loses access, the form sends nothing until the person chooses another.

### Not verified

- The page against an API that has a Meta app. Only faked answers have shown it both ways.

## PR 3 — Token refresh

- [x] API's library: `ThreadsAdapter::refresh_tokens`, in `src/threads/refresh.rs`. D9.
- [x] A channel's status is about the token it holds: `replace_token` and `still_holds`, which connecting, refreshing and publishing share. D9.
- [x] Worker: `refresher`, an hourly loop beside the poller.
- [x] README and product direction: Postwhere keeps the access, and what a private profile must do.
- [x] The operator approves D9.
- [ ] After merging: a real token more than a day old is refreshed, and the old one is tried afterwards.

### Tests

In `apps/api/tests/threads_refresh.rs`, against the fake Threads, where a refresh ends the old token:

- a token with 52 days left is replaced, sealed, with 60 days; one with 53 is left; and the new one is not refreshed again;
- a token Threads answers 190 for sets the channel `access_revoked`, and is not sent again;
- a 500, a 400 with another code, an unreadable answer, and a token that has already expired change nothing, and a later try succeeds;
- a token sealed under another key is left alone, and the next channel is still refreshed;
- a reconnect during a refresh keeps its token and stays `active`, whether Threads accepted or refused the old one, and whether the answer arrives before or after the reconnect commits;
- a publication refused on the old token during a refresh leaves the channel `active` with the new one.

In `apps/worker/tests/threads_refresh.rs`, Worker's loop refreshes a due token as soon as it starts.

### Verified

On 2026-12-27, on macOS 27.0.1:

- The tests above. Without the lock, the reconnect test fails. Without setting the channel `active`, the publication test does.
- `cargo test --workspace --locked --no-fail-fast`: 185 of 186 pass, with Worker's tests run again on their own after the machine was too busy for Restate. `an_instance_that_never_answers_the_connection_refuses` fails on this version of macOS without this change too, per [00015's plan](../00015-dev-environment/plan.md). `cargo clippy --workspace --all-targets --locked -- -D warnings` and `cargo fmt --all --check` are clean.
- From `pnpm dev`, a channel seeded with a made-up token that had 10 days left. Worker sent it to the real Threads on starting. Threads answered HTTP 400 with code 190, and the channel became `access_revoked`. The log named the channel and did not hold the token.

### Not verified

- A successful refresh against the real Threads. Meta refreshes only a token that is at least a day old.
- Whether Meta's old token works after a refresh, and what Threads answers once an owner removes the app or a private profile's permission ends.
