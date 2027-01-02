# Plan 00030 — LinkedIn profiles and pages

1. Migration: the two providers, `linkedin_authorization` and `linkedin_channel`. The `lauth` id prefix.
2. API: `linkedin.rs` connects, and `linkedin/publish.rs` publishes. `access_expires_at` on `Channel`, and which kinds can be connected on the channel list.
3. Worker: hands both kinds to one adapter, and replaces a page's name when its access ends.
4. Web: two connect buttons, a page to choose pages on, both names, and the warnings about access that ends.
5. Settings in `.env.schema`, standalone's Compose file and `start.sh`. The README and `docs/product.md`.

## Verified

| What | How |
| --- | --- |
| Connecting, choosing pages, reconnecting, who may connect, and each app on its own | `cargo test -p postwhere-api --test linkedin_channels` |
| Posting as the person and as the page, and every row of spec D6 | `cargo test -p postwhere-api --test linkedin_publishing` |
| A page's name goes before its access ends, and nothing is sent after | `cargo test -p postwhere-api --test linkedin_publishing` |
| Reserved characters and hashtags | `cargo test -p postwhere-api --lib linkedin` |
| When the warnings about access start | `pnpm --filter @postwhere/web test` |
| Everything else in API and Worker still works | `cargo test -p postwhere-api -p postwhere-worker`, and Clippy |
| Standalone's Compose file is valid | `docker compose -f infra/standalone/compose.yaml config -q` |

The API tests run against a stand-in for LinkedIn, which answers as its guides describe. It names a page only to an administrator, has no request for several pages at once, and can refuse one past its daily limit.

The operator connected their own profile at LinkedIn from `pnpm dev`, published one post now, and checked it there.

Checked in Chrome against `pnpm dev`. The browser was given LinkedIn's approval page, and API's answers that depend on LinkedIn. The channels were invented and held no access.

- Each connect button asks LinkedIn for the right access, and returns to the right page.
- A person who cancels at LinkedIn, and an app without the products it needs, each get their own message.
- Choosing among several pages, with one already connected. A page lost meanwhile. No page at all.
- A profile whose access ends in 5 days and a page whose access ends in 50. Only the first has a notice, and it names the person who has to approve. A post planned for 10 days ahead warns about the profile alone, in the composer, on the post and while its time is changed. On a phone, the composer's warning is in view beside Schedule.
- Lists say which post is the person's and which is the company's.
- The browser checks of 00028 and 00029 again.

## Not verified

- Three of the four posts that the intent asks for: one planned for the operator's profile, and both to a page.
- Anything about pages against LinkedIn itself. It has to approve the app first. That includes whether it names a page to a content admin.
