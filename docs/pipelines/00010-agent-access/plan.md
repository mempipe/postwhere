# Plan 00010 — Agent access over MCP

The operator chose to ship 00010 as three PRs, in order. Each one is usable on its own.

1. **Review gate** (#50). An API key's publications wait in `awaiting_approval` until a member approves or cancels them in Web, per D1 and D4. An agent can already post this way through the REST API with a key.
2. **MCP server.** A stdio client package, `apps/mcp`, that calls the REST API with an organization's key. It is a client, not a fifth service, per the intent's constraint. Its create tool requires the agent's `Idempotency-Key`. D5 to D7.
3. **Activity log.** D2, D3 and D8 to D11, including who created each publication, which the intent asks for.

## PR 1 — Review gate

- [x] Migration widening `publication_state_check` with `awaiting_approval`.
- [x] `PublicationState::AwaitingApproval`. A create picks the state from the caller's actor.
- [x] Edit and cancel accept `awaiting_approval`.
- [x] `POST …/approve`, refusing a key with 403 `forbidden` and any other state with 409 `state_conflict`.
- [x] Edit, retry, and resolve refuse a key with 403 `forbidden`, so a key cannot change text after approval or send a failed publication out again. Cancel refuses a key unless the publication is still waiting.
- [x] Web: the state's label and warning, and an Approve button beside Cancel. A waiting publication on a channel that cannot publish says so. The list refreshes while a draft waits and when the operator returns to the page, and Approve checks the deadline again when clicked.
- [x] README: a key's publications wait for approval.

### Verified

- `cargo test -p pipewhere-api --test publication_approval`: a key's publication waits, a key cannot approve, a member approves once, and a second approval conflicts. Any member role may approve. A key gets 403 and changes nothing when it edits a waiting, scheduled, or failed publication, retries a failed one, resolves an unknown outcome, or cancels a scheduled or preparing one. A key may cancel its waiting publication.
- `cargo test -p pipewhere-api --test publication_transitions`: the transition table now includes `awaiting_approval` and `approve`, for every state.
- `cargo test -p pipewhere-api --lib`: the schema lists the approve endpoint, the `forbidden` code, and the state.
- `cargo test -p pipewhere-worker`: the poller leaves an `awaiting_approval` publication whose time has passed untouched, with no attempt.
- `pnpm --filter @pipewhere/web test` and `typecheck`: the state's description before, at, and past its time and deadline, its approve and cancel offers, the late-approval warning, and when an approval is too late.
- `cargo clippy --workspace --all-targets -- -D warnings` and `cargo fmt --check`: clean.

### Failures outside this change

These were seen on the builder's machine, macOS on Darwin 27:

- `mastodon_publishing::an_instance_that_never_answers_the_connection_refuses` fails in its own setup, before any API call. The test expects the kernel to drop a connection silently once a listener's accept queue is full. This kernel resets it instead.
- `publication_runs::a_run_held_before_its_commit_continues_on_the_new_code` and `a_crash_after_the_instance_accepts_a_post_never_posts_again` failed at `send_run` in the full parallel run, which starts one Restate container per test. Each passes when run alone.

### Not verified

- Web in a browser. The Approve button and the waiting state's look were not exercised against a running stack.

## PR 2 — MCP server

- [x] `apps/mcp`: reads its four variables, and exchanges the key at Auth on every tool call, per D5.
- [x] Tools `list_channels`, `create_publication`, `list_publications`, and `get_publication`, answering with API's JSON, per D6.
- [x] Every tool refuses an argument it does not name, per D6.
- [x] `create_publication` requires the agent's `idempotency_key`. Refusals name API's code. A dropped connection, a 5xx, or an unreadable success says the outcome is unconfirmed and to call again with the same key. A request that never reached API says so, per D7.
- [x] README: how to add the server to Claude Code, and its tools. Its test commands join the Develop section.

### Verified

- `pnpm --filter @pipewhere/mcp test`: 18 tests pass.
- 4 of them test `readEnv`: every variable read, a missing one refused, a trailing slash dropped, and a URL without an `http` scheme refused.
- The other 14 share one real server, started once as a child process over stdio, with the SDK's client, against a fake Auth and API on a local port. Each test resets the fake's routes and request log. They cover:
  - the organization's path and the issued token on each request;
  - the key and body sent unchanged on a create and its repeat, and no `planned_at` when the agent leaves it out;
  - a create without a key, and a create with an unknown `plannedAt`, each reaching neither Auth nor API;
  - a key holding `€`, which fetch cannot send, reported as never sent rather than unconfirmed;
  - a 5xx, a dropped connection, and an unreadable 201 each reported as unconfirmed;
  - a refusal's code and status;
  - a fresh token for each call, and a key Auth refuses stopping the next call before API;
  - `get_publication` combining both reads, and stopping at a 404;
  - `list_publications` passing its cursor.
- Two mutations were caught: answering a 5xx as a refusal, and dropping the `Idempotency-Key` header.
- `pnpm --filter @pipewhere/mcp typecheck`: clean.
- Against the local Compose stack at `39f6078`, through the real server, a script used a throwaway organization with a key and a channel row inserted in PostgreSQL. It ran with the MCP code of `f5c21d9`, and again with that of `3cefdc8` and a new key. Both runs gave the answers below, except two. The second run's list held both runs' publications, and it did not repeat the revocation check:
  - The tools were listed, and `list_channels` returned the channel.
  - A create answered `awaiting_approval`. Its repeat with the same key returned the same publication id.
  - The same key with a different body answered `idempotency_key_reused (422)`. A short key answered `invalid_idempotency_key (400)`. An unknown channel answered `channel_not_found (422)`.
  - `get_publication` returned the publication with no attempts, an unknown id answered `not_found (404)`, and `list_publications` returned the one publication with a null cursor.
  - A wrong key answered Auth's `INVALID_API_KEY (401)`. At `f5c21d9`, after the key was revoked through Auth, the same running server's next call failed the same way.
- That API refuses a token issued before its key was revoked is API's own test, `a_disabled_expired_or_deleted_key_is_unauthorized_while_its_token_is_valid` in `apps/api/tests/access.rs`. Either that check or Auth's refusal to exchange the key stops the next call. The exchange runs first, so the agent sees Auth's refusal.

### Not verified

- A real agent. No MCP client other than the SDK's has run the server, so how an agent reads the tool descriptions and errors is untested. The operator connecting Claude Code to their own organization would test it.
- A create whose first call committed and whose answer was lost, retried against the real API. The fake covers the error message, and 00002's tests cover API returning the stored result.
- Windows.

## PR 3 — Activity log

For #110. The operator widened it to posts recorded by hand, per D8.

- [x] API: the `activity` table, and one row written with each action on a publication or a manual record, per D3 and D9.
- [x] API: `GET …/activity`, for the organization or for one publication, per D10.
- [x] Web: the words for each action and what it changed, with tests, per D11.
- [x] Web: the activity page, and a link to it from the list and from each publication's card.
- [x] README and product page.
- [x] Check each part of the outcome in a browser against `pnpm dev`.
- [x] The operator approves D9 to D11.

### Verified

Run on macOS, Darwin 27.

- The Rust workspace's tests: 220 of 221 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as under PR 1. Worker's tests ran three at a time.
  - `activity.rs`: every endpoint in the API schema that changes a publication or a manual record writes one row, or one for each publication a batch creates. A publication's history names who did what, with the values before and after, also when another change commits while the action waits. A removed record can be read in full. A refused or repeated request, or an edit that changes nothing, writes nothing. An API key and a stranger cannot read the log.
  - The tests failed when a removal was not logged, when the publication actions were not logged, and when the list ignored the organization.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`: pass, 106 tests.
- In headless Chrome, a script with 33 checks against `pnpm dev`, from a separate copy of the checkout with its own data. The channel was a database row with no stored access, so nothing could be sent.
  - An agent's publication was changed and approved by a teammate, then cancelled by the owner. Its history showed each step, and the text before and after.
  - The owner saw the key's name, and the teammate its id.
  - A record made by one member and removed by another still showed what it said, and both names.
  - The organization's page showed what the agent wrote and what the teammate changed. "Send again" with the text untouched made one entry.
  - Opening History kept what was being written on the organization's page.
  - Older pages, a member who left, a failed refresh, names that could not load, a reader removed from the organization while the page was open, and a stranger's visit each showed what D11 describes. The page fits a 380 px screen, also with a 300-character address. The console showed no error.

### Not verified

- A screen reader.
- The page's speed with a very long log. The table has no index beyond its id.

## PR 4 — A revoked key keeps its name

- [x] Web turns a key off instead of deleting it, and lists it as revoked, per D12.
- [x] The log shows a key's first characters after its name, per D11.
- [x] A test that Auth still lists a disabled key by name.
- [x] Check it in a browser against `pnpm dev`.

### Verified

- `pnpm --filter @postwhere/auth test`: 25 tests pass. `pnpm --filter @postwhere/web test`: 107 pass. Both type checks are clean.
- API's `a_disabled_expired_or_deleted_key_is_unauthorized_while_its_token_is_valid`, from 00001, already covers a token issued before the key was turned off.
- In headless Chrome, 10 checks from a separate copy of the checkout. An owner revoked a key that had created a publication. Auth refused the key and API refused its earlier token. The key was listed last, marked "Revoked", also after a reload. The activity log still named it. The page fits a 380 px screen, and the console showed no error.
- Two of those checks used an organization with 122 keys, all but two revoked. Both working keys were listed first, and the newest could be revoked. Without the sort, the newest was missing from the list. No automated test covers this limit.
- In a separate run, an owner revoked a key and made another with the same name. The log told the two apart by their first characters. A member saw both keys' ids. The log fits a 380 px screen.
