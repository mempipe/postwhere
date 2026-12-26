# Product direction

What Postwhere is for, and where it is going. Each part says whether it is built, decided or proposed. A proposed item is not settled, and nothing here approves work. Work starts from an approved intent in [`docs/pipelines/`](pipelines/README.md), and approved decisions there stand until one is overturned.

## Goal

**Decided.** Postwhere is an open lifecycle and automation pipeline for social posts. People and agents plan, approve, publish and track every post in one place, whoever or whatever publishes it. We build it for our own products first, then for others.

## Built

- A person's approval of agents' posts.
- Scheduling.
- Publishing text to Mastodon and Threads.
- The outcome of each post, and a record of each attempt.
- An MCP server for agents.

Designed and approved, but not built: the activity log ([00010 D2 and D3](pipelines/00010-agent-access/spec.md)).

## Decided

**Lifecycle.** Every post follows one path:

> Idea or draft → approval → scheduled → publishing → published, failed or outcome unknown → results

The direction is decided. The new stage names, "idea or draft" and "results", are proposed. API keeps the names and states in [00002 D1 and D3](pipelines/00002-publication-contract/spec.md).

Still missing:

- drafts without a channel, beyond the private text API can already store
- posts published by a person or an agent
- video and previews
- results
- webhooks

**Webhooks.** Postwhere will tell other tools when a post changes. The details are proposed below.

**Platforms.** The goal is to cover YouTube, Instagram, Facebook Pages, Threads, Mastodon, X, TikTok and Reddit. How we reach each one is proposed below.

**Not now.** A general task manager, a comment inbox, an AI writer, or a workflow builder.

## Proposed

### Principles

1. The post's record is the product. Publishing is one step in it.
2. Each post says who publishes it: Postwhere, an agent or a person. Any platform can be tracked before we integrate with it.
3. A post someone reports is marked as reported, not as confirmed by Postwhere.
4. Agents and automations never approve their own work.
5. An uncertain publish is never repeated automatically.
6. PostgreSQL holds the truth. Events describe changes and are not the source of state.
7. Borrow ideas from other projects, never code.

How these relate to approved decisions:

- **2 and 3 do not fit yet.** [00002 D3 and D8](pipelines/00002-publication-contract/spec.md) reserve `published` for a confirmed post and fix the list of providers.
- **4 is already stricter.** An agent cannot approve any post, its own or another's ([00010 D4](pipelines/00010-agent-access/spec.md)).
- **5 and 6 already hold,** through [00002 D4](pipelines/00002-publication-contract/spec.md), [00001 D4](pipelines/00001-infrastructure/spec.md) and [00010 D2](pipelines/00010-agent-access/spec.md).

### Webhooks

- Webhooks announce lifecycle changes. Other tools act back through the API or MCP, with the same permissions and approval rules as any agent.
- Follow [Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md): signed, retried, with a stable event id so receivers can ignore repeats.
- Never include credentials. Block private network addresses.
- A slow or failing webhook never blocks, delays or repeats a post.
- The activity log is the likely starting point, but it covers only actions made through API. Changes made by Worker need events too.
- Later, maybe: built-in automations using the [Open Workflow Specification](https://www.cncf.io/projects/open-workflow-specification/). Revisit when users keep building the same automations with outside tools.

### Platform routes

Researched on 2026-12-26. Checked on 2026-12-27 against the linked pages, except where noted. Recheck before building. Links go to the platform's or service's own page unless marked secondhand.

| Platform | Route | What we know |
| --- | --- | --- |
| YouTube | Direct upload | Public uploads [need no audit](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits) within the default quota. |
| Instagram | [Direct upload](https://developers.facebook.com/docs/instagram-platform/content-publishing) through Facebook Login for Business | [No app review](https://developers.facebook.com/docs/instagram-platform/app-review) is needed for accounts we own or manage. |
| Facebook Page | The same Meta app | Posts made in development mode are [visible only to people with a role on the app](https://developers.facebook.com/docs/development/build-and-test/app-modes). Test whether a live app's posts are public without app review. |
| Threads | Text is built | Video needs a [public link](https://developers.facebook.com/docs/threads/posts). Access [expires after 60 days](https://developers.facebook.com/docs/threads/get-started/long-lived-tokens) unless renewed, which Postwhere does not do yet ([#60](https://github.com/mempipe/postwhere/issues/60)). |
| Mastodon | Text is built | Video [uploads directly](https://docs.joinmastodon.org/methods/media/). |
| X | Direct | X [charges per post](https://docs.x.com/x-api/getting-started/pricing): $0.015, or $0.20 with a link. |
| TikTok | [Zernio](https://zernio.com/pricing), a paid service. Until then, a person posts it. | TikTok's rules [exclude tools for your own team's accounts](https://developers.tiktok.com/doc/content-sharing-guidelines). |
| Reddit | A person posts it, helped by a reminder | New API access reportedly closed on 2026-10-31, with shutdown in March 2027 ([secondhand](https://ppc.land/reddit-to-halt-public-data-api-access-in-march-2027-as-14-000-apps-register/)). [Reddit's changelog](https://support.reddithelp.com/hc/en-us/articles/54353370049684-Changelog-October-8-2026) refused our automated check, so read it first. |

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
