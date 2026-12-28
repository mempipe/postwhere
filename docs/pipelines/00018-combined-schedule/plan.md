# Plan 00018 — My view across organizations

One PR, for #97.

## Steps

1. API: `history_from`, per D1, with tests. Done.
2. Web: combining, order and access, as rules with tests, and one token for many requests, per D2 and D3. Done.
3. Web: the page, the link to it, and the card's organization, per D2 to D4. Done.
4. README and product page. Done.
5. Check each part of the outcome in a browser against `pnpm dev`. Done.
6. The operator approves D1 to D4. Done.

## Verification

### Commands

Run on macOS, Darwin 27, at `6570db4`.

- The Rust workspace's tests: 207 of 208 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan. Worker's tests ran three at a time, because Restate times out on a busy machine.
  - `publications.rs`: every unfinished state is listed whatever its time, finished ones only from the time given, over several pages, and each value API refuses. It was seen to fail with a filter on time alone.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`: pass, 86 tests.
  - `schedules.test.ts`: what stays in view, lost access, a schedule that did not load, an answer that arrives late, the order, and narrowing.
  - `api.test.ts`: one token for calls made together, a new one before it ends, and another try after a refusal.

### Browser

Checked at `6570db4`. `pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome, with 46 checks. An owner belonged to two organizations, and a teammate to one of them. The channels were rows inserted into the database with no stored access, so nothing was sent to Threads or Mastodon.

- **One view.** Both organizations' publications in time order, each with its state, time, account and organization. One written before 150 others, and planned for tomorrow, was in its place. One whose outcome had been unknown for 20 days was at the top. Once it was settled, it stayed in view and could be sent again, also when API's answer to it was lost. When a teammate settled one first, the open form stayed, with what was typed, and said so. The rest of the history stayed at a week.
- **Narrowing.** To one organization, then to one of its profiles. A teammate with one organization could choose its profiles straight away.
- **A teammate.** They saw only the shared organization. Nothing the services sent to their browser named the other, its work or its id.
- **Lost access.** After the owner removed the teammate, a refresh took away the work and the organization's name, while another organization's answer was held back for 9 seconds.
- **Incomplete.** With one schedule failing, the page named it and said the view was incomplete. The other still showed, also when the page was opened during the failure. A failed list of organizations was said too, and so was a failed check of the scheduler, which hid no schedule. An older failed check did not replace a newer good one. With nothing loaded, the page did not say that nothing was waiting.
- **Slow.** A schedule held back for 3 seconds was named as loading, and the other showed meanwhile.
- **Acting.** An agent's publication was approved, and another cancelled, each through its own organization. No request named two organizations.
- **An open form** kept its text when its publication moved from "Waiting" to "Finished".
- **Going back.** "Show 30 days earlier" loaded 150 more, over two pages. A change that was saved meanwhile did not undo it.
- **Tokens.** Five refreshes asked Auth for no new token. A token request that never answered was given up after 10 seconds, and Refresh then worked. After somebody else signed in on the same page, every request to API was theirs.
- At 380 px the page fits. The console showed no error.
- An organization's own list still works.

### Speed

API's query took 6 ms with 20,000 publications of 500 characters in one organization, by `explain (analyze)` in the same database. It has no index of its own, because that is about five years of ten posts a day.

### Not verified

- A screen reader.
- More than three organizations in one view.
- Auth's limit on token requests in a production build. Its rule was read in Better Auth 1.7.16.
