# Plan 00028 — Work in one organization at a time

1. API keeps finished publications beside unfinished ones in `history_from`.
2. `entries.ts` groups, orders and counts. It has no React in it.
3. `organizations.tsx` loads every organization. `work.tsx` narrows one to the page's address.
4. `workspace.tsx` and `side-bar.tsx` frame every page. `today.tsx`, `schedule.tsx` and `panel.tsx` fill it.
5. The old combined page and the organization's page go. Their addresses redirect.

## Verified

| What | How |
| --- | --- |
| API keeps the other channels of an old unsettled post | `cargo test -p postwhere-api --test publications history_filter` |
| Grouping, order, numbers, the week limit, the switcher's line | `pnpm --filter @postwhere/web test` |
| Types | `pnpm --filter @postwhere/web typecheck` |

Checked in a browser against `pnpm dev`, on a database of its own with invented accounts that hold no access tokens:

- A member of three organizations opens the last one used, switches from Today and from Schedule, and sees no work of the others. The switcher gives the others' numbers.
- One row stands for two channels. A channel with its own text has its own row. An old failure is only under Finished.
- A profile stays between Today and Schedule. A tag finds a post from 20 days ago.
- Settling an unknown outcome changes one channel only. Approving works. A new time moves one channel, and the panel follows it. A post published by hand is recorded in its place.
- Closing the panel keeps the place in the list and returns the focus.
- Older links, a link to a post from 20 days ago, and an organization the person is not in.
- Losing access while the page is open removes the name, the work and the number.
- Desktop, phone, light and dark.

## Not verified

- A screen reader. Names and focus were checked, not how they are read out.
- A connected Mastodon or Threads account. Nothing in this work changes how posts are sent.
