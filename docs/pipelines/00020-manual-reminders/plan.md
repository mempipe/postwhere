# Plan 00020 — Remember to publish by hand

One PR, for #99.

## Steps

1. API: the table, the reminder endpoints, the publish request, drafts, records and the log, per D1 to D5 and D7, with tests. Done.
2. Web: the composer's rules and the order of both schedules, with tests, per D2, D3 and D6. Done.
3. Web: "By hand" in the composer, the reminder's card on both pages, and the activity page. Done.
4. README and product page. Done.
5. Check each part of the outcome in a browser against `pnpm dev`. Done.
6. The operator approves D1 and D3 to D7. Done on 2026-12-30.

## Verification

### Commands

Run on macOS, Darwin 27.

- The Rust workspace's tests: 229 of 230 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan. Worker's tests ran three at a time.
  - `reminders.rs`: planning with and without a publication, a repeated request, each input API refuses, changing, cancelling, finishing once when two people try, drafts, who may use reminders, the log, and paging. Five rules were taken out of a copy of the code, and five of its tests failed.
  - `activity.rs` fails for a reminder endpoint that writes no row in the log.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test`: 118 pass. Its type check and build pass. `pnpm --filter @postwhere/mcp test`: 18 pass.

### Browser

`pnpm dev` ran from a separate copy of the checkout with its own data. Scripts drove headless Chrome, with 68 checks. An owner and a teammate shared one organization, and the owner had a second one. The channel was a row inserted into the database with no stored access, so nothing could be sent.

- **Plan.** With no channel connected, a post by hand could be planned alone. With one, a single request scheduled the publication and two reminders, one with its own text and time. A blank network was refused before anything was sent.
- **Draft.** A draft with two places came back whole after a reload, and left the list once it was published. When a teammate planned an open draft by hand, saving it was refused, and the list showed the plan at once. A save with "By hand" unticked said that it left the places out.
- **Lost answer.** Sending again planned nothing twice. The list showed each reminder once, and one cancelled in between did not come back. When a request to record a post was lost and a teammate had cancelled its reminder, the page sent the member to the organization's list to check. The page loaded that list first, so a post that was already recorded was in it before the page said where to look.
- **Let the time pass.** A reminder turned due without a click. It was first in My view, a month late. No publication attempt was ever made.
- **Act.** Change, copy, cancel and record worked in place. A teammate saw a change within one refresh. When both recorded the same post, there was one record, and the second person was told why. The page also said so when a change or a cancel came after a teammate had ended the reminder. These messages stayed on screen from deep in a long list, also at 380 px. A change to a reminder that a teammate had changed was refused, and the typed text stayed.
- **My view.** It showed reminders from both organizations, under any profile, and one was finished there.
- **The log** named who planned, changed, cancelled and recorded each post. It showed the whole text of a cancelled one.
- **Failure.** When reminders could not load, both pages said so. The organization's page still showed the rest.
- "Record a post" on its own still works, because its form now serves both.
- Both schedules and the activity page fit 380 px. The console showed no error beyond the refusals and lost answers the scripts caused.

### Not verified

- What the page shows after a repeated request, a lost answer or a teammate's action, by an automated test. Web has no component tests, so only the browser checks cover it. If these pages grow, add one for a repeated batch request.
- A screen reader.
- The lists with thousands of reminders. Web loads them all, 100 to a request, on every refresh.
