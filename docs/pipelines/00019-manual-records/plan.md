# Plan 00019 — Record a post published by hand

One PR, for #98.

## Steps

1. API: the table and the three endpoints, per D1 and D2, with tests. Done.
2. Web: the form's rules and the order of the list, with tests, per D3. Done.
3. Web: the form, the record in the list, and the sentence in My view, per D3. Done.
4. README and product page. Done.
5. Check each part of the outcome in a browser against `pnpm dev`. Done.
6. The operator approves D1 to D3.

## Verification

### Commands

Run on macOS, Darwin 27, at `3d8f92a`.

- The Rust workspace's tests: 212 of 213 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan. Worker's tests ran three at a time, because Restate times out on a busy machine.
  - `manual_records.rs`: what a record keeps and who reported it, that it makes no publication, draft or attempt, each input API refuses, who may use records, removing one, and paging. The tests failed when the check on time, on the organization or on API keys was taken out.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`: pass, 89 tests.

### Browser

Checked at `3d8f92a`. `pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome, with 46 checks. An owner and a teammate shared one organization. Its channel was a row inserted into the database with no stored access, so nothing could be sent.

- **Record.** The teammate recorded a post with its network, account, text, time and link. The browser sent one request, to the records. A link that would run as a script and a time still to come were refused. A refresh kept what was typed.
- **Find.** The owner found it in the list, in its place by time. It read "Reported by hand" and named the teammate. A delivery beside it still read "Published", and an unknown outcome was still settled on its own card.
- **Nothing sent.** The numbers of publications, attempts and pieces of content stayed the same.
- **Lost answer.** The form said to look in the list first. The record was there, and the text stayed in the form.
- **Remove.** It asks first. A second member removing the same record saw it go too.
- **Loading.** With the records failing to load, the page said so and showed the publications. The 10-second refresh did not load records.
- **A reporter who left.** The record stayed, without a name, and they could no longer load records.
- **Drafts**, which now load through the same code, were still saved, found and opened.
- At 380 px the form and the card fit. The console showed no error.

### Not verified

- A screen reader.
- The list with thousands of records. Web loads them all, 100 to a request.
