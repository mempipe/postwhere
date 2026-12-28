# Spec 00018 — My view across organizations

## Decisions

### D1 — API lists publications planned from a time onwards

Proposed: awaiting operator approval.

`GET /v1/orgs/{organization_id}/publications` takes an optional `planned_from`, an RFC 3339 time. It answers only publications planned at that time or later. Order, pages and the cursor stay as [00002 D14](../00002-publication-contract/spec.md) sets them, and the client sends the same `planned_from` with each cursor. A value API cannot read answers 422 `invalid_query`, as [00003 D15](../00003-scheduling-recovery/spec.md) does for `overdue`.

00002 D14 left a time filter to the first client that needs it, and My view is that client. API pages by creation, so a post written months ago for tomorrow can sit on a late page. In one organization's list that is tolerated, per [00011 D3](../00011-web-publishing-one-account/spec.md). In a schedule merged from several organizations, the missing post would leave a gap nobody can see.

Loading every page instead needs no change to API, but the cost grows with an organization's whole history. At 10 posts a day, that is 37 requests for each organization after a year, on every refresh. From a week ago onwards it is one.

### D2 — My view is a page of its own, and combines the organizations in the browser

Proposed: awaiting operator approval.

My view is at `/my-view`, linked from the top of every page. Each refresh reads the person's organizations from Auth, then each organization's publications and channels from API, one organization to a request, per [00002 D6](../00002-publication-contract/spec.md). No request spans organizations, so API's own membership check decides what each person sees.

- **Lost access.** An organization that Auth no longer lists, or for which API answers 404, leaves the view on the next refresh, with its name and its work.
- **A schedule that does not load.** My view names the organization and says the view is incomplete. The others still show. What had already loaded for that organization stays, so a brief failure does not close a form someone is typing in.
- **Refreshing.** As in an organization's list: on opening, on return to the page, on request, and every 10 seconds while anything shown can still change, per [00011 D4](../00011-web-publishing-one-account/spec.md). The scheduler's warning of [00003 D20](../00003-scheduling-recovery/spec.md) shows here too, because a person who works from My view may not open an organization's page.

Tolerated: a refresh makes three API calls for each organization, each with its own token from Auth. Auth allows 100 token requests in 10 seconds, so one open tab reaches that limit at about 33 organizations.

### D3 — What is coming up is first, soonest first

Proposed: awaiting operator approval.

One list, in time order outwards from now:

- **Coming up.** Everything that can still go out, soonest first.
- **Earlier.** Everything else, latest first. A cancelled post is here even if its time is ahead, because nothing more happens to it.

An organization's own list puts the latest planned time first, per [00011 D3](../00011-web-publishing-one-account/spec.md). Across several organizations with weeks scheduled ahead, that would bury today's posts in the middle.

My view starts a week back, so a post that failed over a weekend is still there on Monday. "Show 30 days earlier" goes further back. The page always says the date it starts from.

It can be narrowed to one organization, and then to one of its profiles if it has any. A profile belongs to one organization, so there is no profile choice across all of them.

### D4 — A publication can be put right from My view

Proposed: awaiting operator approval.

Each entry is the same card as in the organization's list, with the organization's name, which links to its page. The account is now named with its network on both pages, such as "@acme on Threads", because the same handle can exist on two networks.

Approving, changing, cancelling, sending again and settling therefore work in place. Each acts through the organization that owns the publication, and API checks the person against it as before. Sending the person to the organization's page instead would mean finding the same publication again in another list.

Writing stays on the organization's page.
