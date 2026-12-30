# Plan 00021 — Find related work with tags

One PR, for #100.

## Steps

1. API: tags on content, content behind each recorded post, the filter on the four lists, and the two tag endpoints, per D1 to D4, with tests. Done.
2. MCP: `tags` on `create_publication`, and `list_tags`, per D4. Done.
3. Web: tags in the composer, on the cards and in drafts, and the filter, per D5. Done.
4. README and product page. Done.
5. Check each part of the outcome in a browser against `pnpm dev`. Done.
6. The operator approves D1 and D3 to D5.

## Verification

### Commands

Run on macOS, Darwin 27.

- The Rust workspace's tests: 239 of 240 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan. Worker's tests ran three at a time.
  - `tags.rs` covers the outcome, and what each decision refuses. Four rules were broken in a copy of the code: a recorded post is no draft, spellings come only from the same organization, a key's request includes its tags, and an API key cannot change tags. Four of its tests failed.
- The migration ran on a database with one record that finished a reminder and one that did not. The first took the reminder's content, and the second got its own.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`: clean.
- `pnpm --filter @postwhere/web test`: 123 pass. The type check and Web's build pass. `pnpm --filter @postwhere/mcp test`: 19 pass.

### Browser

`pnpm dev` ran from a separate copy of the checkout with its own data. Two scripts drove headless Chrome, with 42 checks. An owner and a teammate shared one organization. The channels were rows inserted into the database with no stored access, so nothing could be sent.

- **Both tags.** One piece of writing went to two channels and a place by hand with Onboarding and Tutorial. Either tag found all three. Onboarding also found a draft and a recorded post, and left out a guide tagged only Tutorial.
- **Take one off.** Removing Onboarding from one card changed all three and left Tutorial. A tag that a teammate added in the meantime stayed. The publications' rows in the database did not change.
- **Untagged** writing was scheduled as before.
- **Composer.** Enter added a tag and sent nothing. A tag that was typed and not added was saved too. A draft came back with its tags, and one taken off stayed off.
- **By hand.** Finishing a reminder gave the record the same tags.
- **Filter.** Scheduling a post or saving a draft that it would hide cleared it, also when the tag was chosen while the post was being sent. Two names that differ only in a way that PostgreSQL and JavaScript judge differently each found their own post. When the last use of the chosen tag went, the page said that nothing has it.
- **Last use.** Cancelling a reminder or removing a record that was the last to have a tag took it out of the choices at once.
- **Failure.** When only the tags could not load, every post still showed and the page said what was missing. A save without an answer said so and kept what was typed, and sending it again worked.
- **My view** showed tags and offered no change. The organization's page fits 380 px with an 80-letter tag.

Another script ran the MCP server against the same copy. It listed the tags and submitted a tagged publication, which still waited for approval. A member then found it by its tag.

### Not verified

- What the pages do, by an automated test. Web has no component tests, so only the browser checks cover it.
- A screen reader.
- Filtering with thousands of pieces of content. Tags have no index.
