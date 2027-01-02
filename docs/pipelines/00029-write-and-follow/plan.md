# Plan 00029 — Write a post and follow it to each place

1. `unsent.ts` holds the rules: the key, what is kept, what each answer does, and what a text used again brings. It has no React in it.
2. `writing.tsx` shows that writing on every page and in every window.
3. `compose.tsx` becomes a dialog over any page.
4. API lists everything made from one content, for the warning on a text used again. `panel.tsx` shows what was just sent, and offers its text again.
5. `account-menu.tsx` warns before signing out.

## Verified

| What | How |
| --- | --- |
| Keys, answers, storage, refused storage, older stored forms, reuse | `pnpm --filter @postwhere/web test` |
| Listing what one content made | `cargo test -p postwhere-api --test publications` |
| Types | `pnpm --filter @postwhere/web typecheck` |
| Production build | `pnpm --filter @postwhere/web build` |

Checked in a browser against `pnpm dev`, on a database of its own. Its invented channels hold no access tokens, so Worker fails each post before it reaches a network.

- The composer opens over Today, Schedule, Activity, Settings and the person's own settings, and closing it returns there.
- The cursor is in the text when the composer opens, and after the text when there is some.
- An organization with nothing in it, with and without a connected account, as an owner and as a member.
- Text, tags, channels, a channel's own text and a time survive moving, closing and a reload. Another organization and another person in the same browser do not see them.
- A draft asks before it replaces unsent writing. Signing out warns, and then removes it.
- The same writing sent from two windows at once makes one post. A window that missed the send cannot post it again.
- An answer held back while the person switches organization, writes something newer or signs out. It changes nothing but its own writing.
- The connection is cut after API creates two posts. A reload still says so, and "Send again" leaves two posts.
- Two channels are followed from the page they were sent from. The states "published" and "unknown" were set in the database. The failure was Worker's own, and showed within 6 seconds.
- A text used again ticks nothing, and warns only for the channels its post went to, however long ago, as they are now.
- A browser that refuses storage says so.
- On a phone, writing, sending to two channels and following both failures.
- The browser checks of 00028 again.

## Not verified

- A screen reader. Names and focus were checked, not how they are read out.
- A connected Mastodon or Threads account. Nothing in this work changes how Worker sends posts.
- Browsers other than Chrome.
