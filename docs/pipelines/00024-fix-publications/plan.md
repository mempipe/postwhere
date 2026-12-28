# Plan 00024 — Fixing a publication from the web UI

Built in one PR, for #105.

## Steps

1. API: `resolve` takes the post's address without its id, per D1, with a migration of the table's check. Edit, approve, retry and resolve can name the revision they were written for, per D2. Done.
2. Web: the forms' rules in `publishing.ts`, per D2 and D3, with tests. Done.
3. Web: the forms on each card. Done.
4. README and product page. Done.
5. Check each part of the outcome in a browser against `pnpm dev`. Done.
6. The operator approves D1 to D4. Done on 2026-12-28.

## Verification

### Commands

Run on macOS, Darwin 27, at `7a2158e`.

- `cargo test --workspace --locked --no-fail-fast`: 196 of 197 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan.
  - `publication_transitions.rs`, changed first and seen to fail: settling with a link alone, refusing neither a link nor an id, the table's check, and an edit, an approval, a retry and a settlement written for an older revision, including one that waits for the change to commit.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`: pass. `pnpm --filter @postwhere/mcp test`: pass.

### Browser

Checked at `7a2158e`. `pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome. The channels were rows inserted into the database with no stored access, so nothing was sent to Threads or Mastodon. Failed and unknown states were set in the database.

- **Change.** Only the touched field was sent, and a colleague's earlier change to the time stayed. The other channel's copy stayed. A passed time and a blank text were refused before sending. After a lost answer the card showed what was saved, and the form opened again could put the old text back.
- **Moved on.** A draft approved, a publication failed and one cancelled, each before the list refreshed, were not changed by a save. The card showed the new state and one message, and the typed text stayed.
- **Changed by someone else.** A colleague's change to the text or the time stopped the form, before or after a save was tried. The typed text stayed, and the form opened again showed theirs. A form that stopped when its publication failed stayed stopped when that was scheduled again.
- **An agent's draft.** Changing it did not approve it. When a colleague had changed it before the list refreshed, Approve did nothing and the card showed their text. Pressed again, it approved. A draft past its deadline could be approved after its time was changed.
- **Send again.** The text shown is the text that went out, after putting it back. When a colleague changed the text before the list refreshed, or between the save and the retry, nothing went out until the member opened the form again. After a retry that never arrived, a second press sent it. After a lost answer, the card showed it as scheduled and could not send it twice. When the retry had failed again unseen, a second press changed and sent nothing, and said that the publication moved on. Opened again, the form sent it.
- **Settle.** A link published it, and the card showed the link. A missing or unsafe link was refused. "Nothing was posted" warned first. The card then said that a member confirmed it, and offered "Send again". A finding about one attempt did not settle a later one, even at the same planned time.
- Cancel and approve work as before.
- The forms fit at 380 px, opening one moves the focus into it, and Chrome names each button and field.

### Not verified

- Sending a failed post again to a real account, or settling a real unknown outcome.
- A screen reader.
