# Plan 00018 — My view across organizations

One PR, for #97.

## Steps

1. API: `planned_from`, per D1, with tests. Done.
2. Web: combining, order and access, as rules with tests, per D2 and D3. Done.
3. Web: the page, the link to it, and the card's organization, per D2 to D4. Done.
4. README and product page. Done.
5. Check each part of the outcome in a browser against `pnpm dev`. Done.
6. The operator approves D1 to D4.

## Verification

### Commands

Run on macOS, Darwin 27, at `b443918`.

- The Rust workspace's tests: 207 of 208 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan. Worker's tests ran three at a time, because Restate times out on a busy machine.
  - `publications.rs`: the list from a planned time, over two pages, with the time itself included, together with `overdue`, and each value API refuses. It was written first and seen to fail.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`: pass, 81 tests.
  - `schedules.test.ts`: lost access, a schedule that did not load, the order, and narrowing.

### Browser

Checked at `b443918`. `pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome, with 26 checks. An owner belonged to two organizations, and a teammate to one of them. The channels were rows inserted into the database with no stored access, so nothing was sent to Threads or Mastodon.

- **One view.** Both organizations' publications in time order, each with its state, time, account and organization. One written before 150 others, and planned for tomorrow, was in its place.
- **Narrowing.** To one organization, then to one of its profiles.
- **A teammate.** They saw only the shared organization. Nothing the services sent to their browser named the other, its work or its id.
- **Lost access.** After the owner removed the teammate, a refresh took away the work and the organization's name.
- **Incomplete.** With one schedule failing, the page named it and said the view was incomplete. The other still showed, also when the page was opened during the failure. A failed list of organizations was said too.
- **Acting.** An agent's publication was approved, and another cancelled, each through its own organization. No request named two organizations.
- **An open form** kept its text when its publication moved from "Coming up" to "Earlier".
- **Going back.** "Show 30 days earlier" loaded 150 more, over two pages.
- At 380 px the page fits. The console showed no error.
- An organization's own list still works.

### Speed

API's query took 6 ms with 20,000 publications of 500 characters in one organization, by `explain (analyze)` in the same database. It has no index of its own, because that is about five years of ten posts a day.

### Not verified

- A screen reader.
- More than two organizations in one view.
