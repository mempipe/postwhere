# Plan 00017 — Find draft content

Built in one PR, for #96.

## Steps

1. API: the two tables and the three endpoints, per D3, with tests. Done.
2. API: publish a draft through the batch, per D4, with tests. Done.
3. Web: the rules in `publishing.ts`, with tests. Done.
4. Web: the composer and the list, per D5. Done.
5. README and product page. Done.
6. Check each part of the outcome in a browser against `pnpm dev`. Done.
7. The operator approves D3 to D5.

## Verification

### Commands

Run on macOS, Darwin 27. API and Worker at `e5588c1`, Web at `a2db697`.

- The Rust workspace's tests: 204 of 205 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan. The suite ran in three groups at once, and two Worker tests timed out on the overloaded machine. `cargo test -p postwhere-worker --test publication_runs`, run alone, passes 12 of 12.
  - `drafts.rs`: what a draft keeps, what the list holds and how it pages, refused input saving nothing, who may use drafts, publishing one, acting on an older revision, and ten members publishing one draft at once.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`: pass.

### Browser

`pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome, with 35 checks. The channels were rows inserted into the database with no stored access, so nothing was sent to Threads or Mastodon.

- **Save.** With no channel connected, a draft was saved. No publication was created.
- **Find.** A second browser session, signed in afresh, found the draft in the list, opened it and changed it.
- **What returns.** The ticked channels, one channel's own text, another's own time, and a shared time not chosen yet.
- **Publish.** The text on screen went out once to each channel, also after a lost answer was sent again. The draft left the list, and its content kept that text.
- **Two members.** A save or a publish from an older version was refused, and the form stopped with the text still there. The writer could take the latest version or keep their text as new writing. A draft one member had published could not be published again by the other.
- **Lost answers to a save.** The form says to look under Drafts, or that the draft changed.
- **Unsaved writing.** Opening another draft, or closing this one, asks first.
- **Time and access.** A draft with a passed time, or with a channel that lost access, can be saved but not published.
- At 380 px the form and the list fit. Opening a draft moves the focus into its text. Chrome names every control.

### Speed

The list's query took 9 ms with 20,000 published pieces of 500 characters in one organization, by `explain (analyze)` in the same database. It has no index of its own, because that is about five years of ten posts a day.

### Not verified

- A draft published to a real account. The request is the one the composer already sent, with the draft named.
- A screen reader.
