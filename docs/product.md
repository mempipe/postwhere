# Product direction

What Postwhere is for, and where it is going. This page approves no work and overturns no approved [pipeline](pipelines/README.md) decision.

## Goal (decided)

Postwhere is an open lifecycle and automation pipeline for social posts. People and agents plan, approve, publish and track every post in one place, whoever or whatever publishes it. We build it for our own products first, then for others.

## Built

Approval of agents' posts, scheduling, publishing text to Mastodon and Threads, outcomes and attempts, and an MCP server for agents.

Designed, not built: the activity log ([00010 D2 and D3](pipelines/00010-agent-access/spec.md)).

## Decided

**Lifecycle.** Idea or draft → approval → scheduled → publishing → published, failed or outcome unknown → results.

The new stage names, "idea or draft" and "results", are only proposed. Today only agents' posts wait for approval, and only a person can approve them ([00010 D4](pipelines/00010-agent-access/spec.md)). API keeps the names and states in [00002 D1 and D3](pipelines/00002-publication-contract/spec.md).

Still missing: a way to find and work on drafts without a channel (API already stores their text), posts published by a person or an agent, video, previews, results and webhooks.

**Webhooks.** Postwhere will tell other tools when a post changes.

**Platforms.** Cover YouTube, Instagram, Facebook Pages, Threads, Mastodon, X, TikTok and Reddit.

**Rules.** An uncertain publish is never repeated automatically ([00002 D4](pipelines/00002-publication-contract/spec.md)). PostgreSQL holds the truth for business records. Events describe changes and are not the source of state ([00001 D4](pipelines/00001-infrastructure/spec.md), [00010 D2](pipelines/00010-agent-access/spec.md)).

**Not now.** A general task manager, a comment inbox, an AI writer, or a workflow builder.

## Proposed

### Principles

1. The post's record is the product. Publishing is one step in it.
2. Each post says who publishes it: Postwhere, an agent or a person. Any platform can be tracked before we integrate with it.
3. A post someone reports is marked as reported, not as confirmed by Postwhere.
4. Agents and automations never approve their own work.

Principles 2 and 3 need new decisions. Today every post needs a channel from a fixed provider list, and a person's report counts only to settle an unknown outcome ([00002 D1, D3 and D8](pipelines/00002-publication-contract/spec.md)). An agent cannot report a post ([00010 D4](pipelines/00010-agent-access/spec.md)).

### Webhooks

- Webhooks announce lifecycle changes. Other tools act back through the API or MCP, with the same permissions and approval rules as any agent.
- Follow [Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md): signed, retried, with a stable event id so receivers can ignore repeats.
- Never include credentials. Block private network addresses.
- A slow or failing webhook never blocks, delays or repeats a post.
- The activity log is the likely starting point, but it covers only actions made through API ([00010 D3](pipelines/00010-agent-access/spec.md)). Changes made by Worker need events too.
- Later, maybe: built-in automations using the [Open Workflow Specification](https://www.cncf.io/projects/open-workflow-specification/). Revisit when users keep building the same automations with outside tools.

### Platform routes

Researched on 2026-12-26. Links are official. Recheck before building.

- **YouTube:** direct upload. Google says public uploads [need no audit](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits) within the default quota.
- **Instagram:** [direct upload](https://developers.facebook.com/docs/instagram-platform/content-publishing) through Facebook Login for Business. Meta says [no app review](https://developers.facebook.com/docs/instagram-platform/app-review) is needed for accounts we manage.
- **Facebook Page:** same Meta app. Test posts made in development mode are [visible only to people with a role on the app](https://developers.facebook.com/docs/development/build-and-test/app-modes). Test whether posts are public without app review.
- **Threads:** text is built. Video needs a [public link](https://developers.facebook.com/docs/threads/posts). Access [expires after 60 days](https://developers.facebook.com/docs/threads/get-started/long-lived-tokens) unless refreshed ([#60](https://github.com/mempipe/postwhere/issues/60)). Private profiles must also approve again after 90 days.
- **Mastodon:** text is built. Video [uploads directly](https://docs.joinmastodon.org/methods/media/).
- **X:** [charges for each post](https://docs.x.com/x-api/getting-started/pricing): $0.015, or $0.20 with a link.
- **TikTok:** its rules [exclude tools for your own team's accounts](https://developers.tiktok.com/doc/content-sharing-guidelines). Proposed route: [Zernio](https://zernio.com/pricing), free for two accounts, then paid. Until then, a person posts it.
- **Reddit:** [closed public Data API access](https://support.reddithelp.com/hc/en-us/articles/54353370049684-Changelog-October-8-2026) to new requests on 2026-10-31, and ends it in March 2027. A person posts it, helped by a reminder.

### Order

1. Safe hosting: protected `main`, controlled sign-up, HTTPS, private Worker, tested backups, [#67](https://github.com/mempipe/postwhere/issues/67) and [#60](https://github.com/mempipe/postwhere/issues/60).
2. The full lifecycle on any platform, with the activity log.
3. Webhooks.
4. Video upload and previews.
5. Automated publishing: YouTube, TikTok, Instagram and Facebook, then X.
6. Results, such as views and clicks.
7. Built-in automations, if needed.

### Success

We run all our own posting through Postwhere for a month. Every post has a known outcome, nothing is posted twice, and nothing an agent wrote goes out unapproved.
