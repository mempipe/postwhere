# Plan 00023 — Publishing to several channels at once

Built in one PR, for #104.

## Steps

1. API: share how create and retry claim an `Idempotency-Key`, so both work the same way. When a create names both an unknown channel and unknown content, it now answers `content_not_found` first. Done.
2. API: `POST …/publications/batch`, per D1 and D2. Done.
3. Web: the composer's rules in `publishing.ts`, per D3 and D4, with tests. Done.
4. Web: the composer. Done.
5. README and product page. Done.
6. Check each part of the outcome in a browser against `pnpm dev`. Done.
7. The operator approves D1 to D4. Done.

## Verification

### Commands

Run on macOS, Darwin 27. API and Worker have not changed since `9c49dcc`.

- `cargo test --workspace --locked --no-fail-fast`, at `9c49dcc`: 195 of 196 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan.
  - `publication_batches.rs`, written first and seen to fail: shared and own text and times, a repeated request, ten requests at once with one key, and refused requests creating nothing, including one from an API key.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`, at `9c49dcc`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`, at `657be95`: pass.

### Browser

Checked at `7d7e98e`, except where a line names a later commit. `pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome. The channels were rows inserted into the database with no stored access, so nothing was sent to Threads or Mastodon.

- With one channel, there is nothing to tick and no list. Scheduling works as before.
- With three, none is ticked. "Choose all" ticks them, and each shows its exact text and time.
- One channel's text or time changes alone. The others follow the shared ones.
- When the answer to a create was lost, the composer said so. "Send again" found the same three publications, and the database held three.
- Cancelling one publication left the others. So did a failure: a channel sent now failed, and the other stayed scheduled.
- At `657be95`, a ticked channel lost access before it was sent. It stayed ticked with its status, and nothing was sent. Connected again, both channels got their own text. Unticked instead, only the other one was sent.
- At `657be95`, someone took a ticked channel out of the chosen profile while the text was being written. It stayed ticked with its own text and the reason, and nothing was sent. Under "All channels", both went out as written.
- At `657be95`, written text stayed with its channels. Switching to another team's profile with one channel, or three of four channels losing access, chose nothing for it.
- At `657be95`, a create was lost before it reached API. The profile then lost one channel, and another lost access. The locked form still showed both, and "Send again" created exactly those two. Its times stayed on screen after they passed.
- At `657be95`, the button followed the shared time before a channel was ticked. Undoing a channel's own text or time cleared its message.
- A channel that had left the organization refused the whole request. Nothing was created, and the text stayed.
- Changing the profile kept only the ticks both profiles share. Deleting the chosen profile ticked nothing new.
- At 380 px, the composer fits with a channel's own text and time open.
- Chrome names each checkbox, group and text field.

### Not verified

- A post to real accounts at several channels. Each publication runs as one created alone does.
- A screen reader.
