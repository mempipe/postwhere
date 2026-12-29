# Plan 00019 — Record a post published by hand

One PR, for #98.

## Steps

1. API: the table and the three endpoints, per D1 and D2, with tests. Done.
2. Web: the form's rules and the order of the list, with tests, per D3. Done.
3. Web: the form, the record in the list, and the sentence in My view, per D3. Done.
4. README and product page. Done.
5. Check each part of the outcome in a browser against `pnpm dev`. Done.
6. The operator approves D1 to D3. Done.

## Verification

### Commands

Run on macOS, Darwin 27.

- The Rust workspace's tests, at `3d8f92a`, and nothing in Rust has changed since: 212 of 213 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan. Worker's tests ran three at a time, because Restate times out on a busy machine.
  - `manual_records.rs`: what a record keeps and who reported it, that it makes no publication, draft or attempt, each input API refuses, who may use records, removing one, and paging. The tests failed when the check on time, on the organization or on API keys was taken out.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`, at the same commit: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`, at `58fb0d7`: pass, 89 tests.

### Browser

Checked at `58fb0d7`. `pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome, with 48 checks. An owner and a teammate shared one organization. Its channel was a row inserted into the database with no stored access, so nothing could be sent.

- **Record.** The teammate recorded a post with its network, account, text, time and link. The browser sent one request, to the records. A link that would run as a script and a time still to come were refused. A refresh kept what was typed.
- **Find.** The owner had the page open with a post scheduled, and the record appeared without a click, in its place by time. It read "Reported by hand" and named the teammate. A delivery beside it still read "Published", and an unknown outcome was still settled on its own card.
- **Nothing sent.** The numbers of publications, attempts and pieces of content stayed the same.
- **Lost answer.** The form waited for the list, then said to look there first. The record was there, and the text stayed in the form.
- **Remove.** It asks first. A second member removing the same record saw it go too.
- **Loading.** While the records loaded, the page said that the list was not complete. When either the records or the publications failed to load, the page said so and showed the other. A list that took longer than the 10-second refresh still appeared.
- **Confirmed changes.** A saved record appeared, and a removed one went, also when the list could not load again, or had never loaded. An older answer that arrived late did not bring a removed record back.
- **A reporter who left.** The record stayed, without a name, and they could no longer load records.
- **Drafts**, which now load through the same code, were still saved, found and opened. The 10-second refresh does not load them.
- At 380 px the form fits, and so does a card with a whole address as its network and account. The console showed no error.

### Not verified

- A screen reader.
- The list with thousands of records. Web loads them all, 100 to a request, on every refresh.
