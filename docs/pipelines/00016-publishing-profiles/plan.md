# Plan 00016 — Publishing profiles

Built in one PR, for #95.

## Steps

1. API: the two tables, the `prof` prefix, the three endpoints and `profiles` in the channel list, per D2 to D4. Done.
2. Web: the Profiles card, for creating, changing and deleting profiles. Done.
3. Web: the composer's Profile choice, per D5. Done.
4. MCP: say what `profiles` is in `list_channels`. Done.
5. README and product page. Done.
6. Check each part of the outcome in a browser against `pnpm dev`. Done.
7. The operator approves D2 to D5. Done.

## Verification

### Commands

Run on macOS, Darwin 27. API and Worker have not changed since `f9051b9`.

- `cargo test --workspace --locked --no-fail-fast`, at `f9051b9`: 191 of 192 pass. `an_instance_that_never_answers_the_connection_refuses` fails on this macOS version, as in 00012's plan.
  - `profiles.rs`: a shared channel under two profiles, a change replacing the whole set, a scheduled publication unchanged after its profile is changed and deleted, refused input saving nothing, and another organization's profile not found.
  - `organization_roles.rs`: a member and a key get 403 on creating, changing and deleting a profile.
- `cargo clippy --workspace --all-targets --locked -- -D warnings`, at `f9051b9`: clean.
- `pnpm --filter @postwhere/web test` and `typecheck`, at `2c016cd`: pass.
- `pnpm --filter @postwhere/mcp test` and `typecheck`, at `f9051b9`: pass.

### Browser

Checked at `2c016cd`. `pnpm dev` ran from a separate copy of the checkout with its own data. A script drove headless Chrome. The channels were rows inserted into the database, so nothing was sent to Threads or Mastodon.

- With one channel and no profile, the composer has no Profile choice, and scheduling works.
- A channel in two profiles is listed under both.
- Choosing a profile offers only its channels that can publish, and names the one whose access is revoked.
- Changing to a profile without the channel keeps the text and asks for the channel again. So does changing back.
- Regrouping leaves a scheduled publication on its channel, in the list and in the database.
- A profile with no channels says so, and the operator can choose another.
- Deleting the chosen profile returns the composer to "All channels". The composer then asks for the channel, with or without text, unless one from that profile was picked.
- Text returns to its channel when that channel is connected again.
- An answer from before a save, or from the older of two refreshes, does not replace the newer list.
- When the channel list cannot be loaded after a profile is created or deleted, the card still shows the change.
- At 380 px, a 55-character profile name fits the page, with or without spaces, in the Profiles card and in the composer.
- Chrome names the Channel choice "Channel", without the one that cannot publish.
- A member can choose a profile and reach every channel, but sees no way to change a profile.

### Not verified

- An agent using `profiles` through MCP. The tool passes API's answer through unchanged.
- A publication sent to a real account through a profile. The request is the same as without one.
