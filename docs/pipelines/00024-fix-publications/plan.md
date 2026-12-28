# Plan 00024 — Fixing a publication from the web UI

Built in one PR, for #105.

## Steps

1. API: `resolve` takes the post's address without its id, per D1, with a migration of the table's check. Done.
2. Web: the forms' rules in `publishing.ts`, per D2 and D3, with tests. Done.
3. Web: the forms on each card. Done.
4. README and product page. Done.
5. Check each part of the outcome in a browser against `pnpm dev`. Done.
6. The operator approves D1 to D4.

## Verification

### Commands

Run on macOS, Darwin 27, at `7cbecd7`.

- `cargo test --workspace --locked --no-fail-fast`: 195 of 196 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan.
  - `publication_transitions.rs`, changed first and seen to fail: settling with a link alone, refusing neither a link nor an id, and the table's check.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`, and `pnpm --filter @postwhere/mcp test`: pass.

### Browser

Checked at `7cbecd7`. `pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome. The channels were rows inserted into the database with no stored access, so nothing was sent to Threads or Mastodon. Failed and unknown states were set in the database.

- **Change.** Saving sent only the changed field, and kept a time someone else had changed meanwhile. The other channel's copy stayed. A refresh kept what was being typed. A passed time and a blank text were refused before sending.
- **An agent's draft.** Changing it did not approve it. A draft past its deadline could be approved after its time was changed.
- **Moved on.** A publication cancelled while its form was open was not changed. The card showed where it was, and the typed text stayed.
- **Send again.** A retry that never arrived kept the new text and the form. Pressing again repeated the same key, and there was still one publication. After a lost answer, the card showed it as scheduled and could not send it twice. One sent now ran, failed again, and showed its new reason.
- **Settle.** A link published it, and the card showed the link. A missing or unsafe link was refused. "Nothing was posted" warned first, then offered "Send again".
- Cancel and approve work as before.
- The forms fit at 380 px, and Chrome names each form, button and field.

### Not verified

- Sending a failed post again to a real account, or settling a real unknown outcome.
- A screen reader.
