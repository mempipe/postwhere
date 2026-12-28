# Spec 00018 — My view across organizations

## Decisions

### D1 — API can leave out what finished long ago

Proposed: awaiting operator approval.

`GET /v1/orgs/{organization_id}/publications` takes an optional `history_from`, an RFC 3339 time. It leaves out `published`, `failed` and `cancelled` publications planned before that time. Every other state is listed whatever its time, because something can still happen to it, or a person still has to say what did. Order, pages and the cursor stay as [00002 D14](../00002-publication-contract/spec.md) sets them, and the client sends the same `history_from` with each cursor. A value API cannot read answers 422 `invalid_query`, as [00003 D15](../00003-scheduling-recovery/spec.md) does for `overdue`.

00002 D14 left filters to the first client that needs one, and My view is that client. API pages by creation, so a post written months ago for tomorrow can sit on a late page. In one organization's list that is tolerated, per [00011 D3](../00011-web-publishing-one-account/spec.md). In a schedule merged from several organizations, the missing post would leave a gap nobody can see.

- **Loading every page instead** needs no change to API, but the cost grows with an organization's whole history. At 10 posts a day, that is 37 requests for each organization after a year, on every refresh. With a week of history it is one.
- **Filtering on time alone** would hide an unanswered approval or an unknown outcome once its time is far enough back. Those are what the person most needs to find.

### D2 — My view is a page of its own, and combines the organizations in the browser

Proposed: awaiting operator approval.

My view is at `/my-view`, linked from the top of every page. Each refresh reads the person's organizations from Auth, then each organization's publications and channels from API, one organization to a request, per [00002 D6](../00002-publication-contract/spec.md). No request spans organizations, so API's own membership check decides what each person sees.

- **Each organization on its own.** A schedule shows as soon as it loads, so a slow one holds up nothing else.
- **Lost access.** An organization that Auth no longer lists goes at once, with its name and its work. When access ends in the middle of a refresh, API refuses that organization's schedule. It then counts as not loaded, and goes with the next refresh. Nothing new of it is shown meanwhile.
- **A schedule that does not load.** My view names the organization and says the view is incomplete. The others still show. What had already loaded for that organization stays, so a brief failure does not close a form someone is typing in.
- **Refreshing.** As in an organization's list: on opening, on return to the page, on request, and every 10 seconds while anything shown can still change on its own, per [00011 D4](../00011-web-publishing-one-account/spec.md).
- **The scheduler.** Its warning, per [00003 D20](../00003-scheduling-recovery/spec.md), shows here too, because a person who works from My view may not open an organization's page. Its status belongs to the whole installation, so a refresh asks once. When that fails, My view says it could not check, and the schedules still show.

**One token for many requests.** Web used to ask Auth for a token before every request to API. Now it reuses one until a minute before it ends, on every page. Auth allows 100 token requests from one address, and starts counting again only after 10 seconds without one. Behind a proxy that hides addresses, everyone shares that count ([#67](https://github.com/mempipe/postwhere/issues/67)). By that rule, two open pages of two organizations each would be refused after about 80 seconds. API checks membership on every request, so an older token gives no more access. Signing in as somebody else starts with a new token.

### D3 — What is unfinished is first, soonest first

Proposed: awaiting operator approval.

One list, in two parts:

- **Waiting.** Everything not finished, soonest first. An unanswered approval or an unknown outcome is therefore at the top, and stays until a person settles it. The next posts to go out follow.
- **Finished.** What was published, failed or cancelled, latest first. It starts a week back, so a post that failed over a weekend is still there on Monday. "Show 30 days earlier" goes further back, and the page says the date it starts from. What was under "Waiting" stays in view until the person leaves the page, however old it is. They see what became of it and can send it again, and a form they have open does not vanish when a teammate settles it first. When API's list leaves such a post out, Web asks for it by its id. If that fails, the schedule counts as not loaded, per D2.

An organization's own list puts the latest planned time first, per [00011 D3](../00011-web-publishing-one-account/spec.md). Across several organizations with weeks scheduled ahead, that would bury today's posts in the middle.

Tolerated: a post cancelled before its time is first under "Finished" until that time passes, because the part is in order of planned time.

My view can be narrowed to one organization, and then to one of its profiles if it has any. A profile belongs to one organization, so there is no profile choice across several. A person with one organization can choose its profiles straight away.

### D4 — A publication can be put right from My view

Proposed: awaiting operator approval.

Each entry is the same card as in the organization's list, with the organization's name, which links to its page. The account is now named with its network on both pages, such as "@acme on Threads", because the same handle can exist on two networks.

Approving, changing, cancelling, sending again and settling therefore work in place. Each acts through the organization that owns the publication, and API checks the person against it as before. Sending the person to the organization's page instead would mean finding the same publication again in another list.

Writing stays on the organization's page.
