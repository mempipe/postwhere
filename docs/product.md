# Product direction

What Postwhere is for, and where it is going. This page approves no work and overturns no approved [pipeline](pipelines/README.md) decision.

## Goal (decided)

Postwhere is an open lifecycle and automation pipeline for social posts. People and agents plan, approve, publish and track every post in one place, whoever or whatever publishes it. We build it for our own products first, then for others.

## Built

- [Organizations and team roles](pipelines/00012-team-members/spec.md) control access to connected accounts.
- [Publishing profiles](pipelines/00016-publishing-profiles/spec.md) group an organization's channels, so the composer shows only one team's channels.
- Web can [publish one piece of writing to several channels](pipelines/00023-several-channels/spec.md), each with its own text and time if it needs them.
- Web can [publish text now or at a fixed time](pipelines/00011-web-publishing-one-account/intent.md), show outcomes and attempt details, and cancel waiting publications. It can also [change a waiting publication, send a failed one again, and settle an unknown outcome](pipelines/00024-fix-publications/spec.md). Mastodon, Threads, and [LinkedIn profiles and pages](pipelines/00030-linkedin/spec.md) support text. Worker [refreshes Threads tokens](pipelines/00008-threads-delivery/spec.md).
- Web works in [one organization at a time](pipelines/00028-one-organization/spec.md). Today and Schedule show its work, with one entry for a post that went to several channels. A switcher shows when another organization needs the person.
- Web [keeps unsent writing in the browser](pipelines/00029-write-and-follow/spec.md) through a reload, shows each channel's result after sending, and can use an earlier text again.
- Agents can submit publications through the API or MCP. A person approves or rejects them.
- An [activity log](pipelines/00010-agent-access/spec.md) shows who did what to each publication, and to each post planned or recorded by hand.
- Web can [save a draft](pipelines/00017-find-drafts/spec.md) before a channel or time is chosen. Any member can find it, finish it and publish it. Drafts cannot be deleted yet.
- Web can [record a post a person published themselves](pipelines/00019-manual-records/spec.md), on any network. Schedule shows who reported it, apart from what Postwhere published.
- Web can [plan a post that a person will publish](pipelines/00020-manual-reminders/spec.md), beside the channels Postwhere publishes to. It waits in the schedule until someone records the live post, moves it or cancels it.
- Web can [label writing with tags](pipelines/00021-tags/spec.md) and show only the drafts and posts that have one, across channels and dates. Tags are private. An agent can tag what it submits.

## Decided

**Lifecycle.** Approval when required → scheduled → publishing → published, failed or outcome unknown. Today only agents' publications wait for approval, and only a person can approve them ([00010 D4](pipelines/00010-agent-access/spec.md)). The API keeps the names and states in [00002 D1 and D3](pipelines/00002-publication-contract/spec.md). A draft comes before all of these, and is content with no publication yet ([00017 D1](pipelines/00017-find-drafts/spec.md)). Content that is planned to be published by hand is no longer a draft either ([00020 D3](pipelines/00020-manual-reminders/spec.md)), nor is the content behind a recorded post ([00021 D2](pipelines/00021-tags/spec.md)). Results after delivery are a proposed product stage.

**Ownership.** An organization owns its records and controls access. A channel links one external account to one organization. A person can belong to several organizations. Each request acts in one organization ([00002 D6 and D7](pipelines/00002-publication-contract/spec.md)).

**Writing and delivery.** Content is the private source writing. A publication is a snapshot for one channel with its own time and outcome. Editing the source leaves existing publications alone. A post is what appears on the social network ([00002 D1 and D2](pipelines/00002-publication-contract/spec.md)).

**Webhooks.** Postwhere will tell other tools when a post changes.

**Platforms.** Cover LinkedIn profiles and pages, YouTube, Instagram, Facebook Pages, Threads, Mastodon, X, TikTok and Reddit.

**Rules.** An uncertain publish is never repeated automatically ([00002 D4](pipelines/00002-publication-contract/spec.md)). PostgreSQL holds the truth for business records. Events describe changes and are not the source of state ([00001 D4](pipelines/00001-infrastructure/spec.md), [00010 D2](pipelines/00010-agent-access/spec.md)).

**Not now.** A general task manager, a comment inbox, an AI writer, or a workflow builder.

### Vocabulary for future work

Use these names when discussing future work. Profiles and tags are built. The other linked intents describe proposals, and their terms do not add API entities or change publication states.

| Term | Meaning | Example |
| --- | --- | --- |
| [Profile](pipelines/00016-publishing-profiles/intent.md) | A publishing identity that groups channels in one organization. | A support team and its channels |
| [Tag](pipelines/00021-tags/intent.md) | An optional label for finding related work. Several tags can apply at once. | Tutorial, onboarding |
| [Campaign](pipelines/00022-campaigns/intent.md) | An optional initiative that coordinates several pieces of content around one goal. | Help new users create their first project |
| Launch | A future campaign template for introducing a product or feature. | A new project editor |
| Asset | Reusable creative material. | A product screenshot or demo video |

**Tags come first.** A tag is enough to find tutorials or release notes across channels. Introduce campaigns when the team needs to coordinate a brief, dates, shared assets or results across multiple pieces of content. Keep ordinary publishing possible without either.

For example, a feature launch could include an announcement, a walkthrough and a question for early users. The announcement alone might have two publications, one for Threads and one for Mastodon. They share source content. The campaign connects the announcement to the other two pieces.

## Proposed

### Principles

1. Keep a record from the first draft through the outcome of each publication.
2. Show who publishes at each destination. This could be Postwhere, an agent or a person. Track work on platforms before we integrate with them.
3. Distinguish a person's report from delivery confirmed by Postwhere.
4. Agents and automations never approve their own work.

Principles 2 and 3 are partly built. A person can [plan a post](pipelines/00020-manual-reminders/spec.md) on any network and [record it once it is live](pipelines/00019-manual-records/spec.md), and the record is marked as their report. Neither is a publication, because every publication needs a channel from a fixed provider list ([00002 D1 and D8](pipelines/00002-publication-contract/spec.md)). An unknown outcome that a person settles still reads as published. An agent cannot report a post ([00010 D4](pipelines/00010-agent-access/spec.md)).

### One operator, several profiles

Use a single-member organization for private work. Teams can share an organization when they need the same access. Otherwise each team needs its own organization. Grouping channels into profiles grants no permissions.

Linking to the same public announcement from two organizations leaves each draft private to its organization.

### Webhooks

- Webhooks announce lifecycle changes. Other tools act back through the API or MCP, with the same permissions and approval rules as any agent.
- Follow [Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md): signed, retried, with a stable event id so receivers can ignore repeats.
- Never include credentials. Block private network addresses.
- A slow or failing webhook never blocks, delays or repeats a post.
- The activity log is the likely starting point, but it covers only actions made through API ([00010 D3](pipelines/00010-agent-access/spec.md)). Changes made by Worker need events too.
- Later, maybe: built-in automations using the [Open Workflow Specification](https://www.cncf.io/projects/open-workflow-specification/). Revisit when users keep building the same automations with outside tools.

### Platform routes

Researched on 2026-12-26, and LinkedIn on 2027-01-02. Links are official. Recheck before building.

- **LinkedIn profile:** posts through [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin), which a developer adds to their own app. Access [lasts 60 days](https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens), and only approved partners can renew it without the person, so others connect again.
- **LinkedIn page:** needs [an approved application](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review), open only to registered legal organizations for commercial use.
- **YouTube:** direct upload. Google says public uploads [need no audit](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits) within the default quota.
- **Instagram:** [direct upload](https://developers.facebook.com/docs/instagram-platform/content-publishing) through Facebook Login for Business. Meta says [no app review](https://developers.facebook.com/docs/instagram-platform/app-review) is needed for accounts we manage.
- **Facebook Page:** same Meta app. Test posts made in development mode are [visible only to people with a role on the app](https://developers.facebook.com/docs/development/build-and-test/app-modes). Test whether posts are public without app review.
- **Threads:** text is built. Video needs a [public link](https://developers.facebook.com/docs/threads/posts). Access [expires after 60 days](https://developers.facebook.com/docs/threads/get-started/long-lived-tokens), so Worker refreshes it. Private profiles must approve again after 90 days.
- **Mastodon:** text is built. Video [uploads directly](https://docs.joinmastodon.org/methods/media/).
- **X:** [charges for each post](https://docs.x.com/x-api/getting-started/pricing): $0.015, or $0.20 with a link.
- **TikTok:** its rules [exclude tools for your own team's accounts](https://developers.tiktok.com/doc/content-sharing-guidelines). Proposed route: [Zernio](https://zernio.com/pricing), free for two accounts, then paid. Until then, a person posts it.
- **Reddit:** [closed public Data API access](https://support.reddithelp.com/hc/en-us/articles/54353370049684-Changelog-October-8-2026) to new requests on 2026-10-31, and ends it in March 2027. A person posts it, helped by a reminder.

### Order of work

1. **Make hosting safe.** Protect `main`, control sign-up, serve over HTTPS, keep Worker private, test backups and address [per-client rate limiting](https://github.com/mempipe/postwhere/issues/67).
2. **Use Postwhere every day.** Use the workflow below to test real publishing before refining the dashboard.
3. **Connect external tools.** Send lifecycle webhooks so creative and agent workflows can react to changes. Keep media generation in external tools. A future asset could reference the workflow or model version that produced it.
4. **Support media.** Add video upload and previews using the [media and channel limits](pipelines/00005-media-capabilities/intent.md) work.
5. **Automate more destinations.** Start with YouTube, TikTok, Instagram and Facebook, then X.
6. **Assess results.** Track observations such as views and clicks. Revisit [campaigns](pipelines/00022-campaigns/intent.md) when tags alone cannot answer the team's planning or reporting questions.
7. **Consider built-in automations** if outside workflows repeatedly need the same steps.

### Daily publishing workflow

| Operator goal | Pipeline to review |
| --- | --- |
| Choose who speaks and check the destination accounts. | [Publishing profiles](pipelines/00016-publishing-profiles/intent.md) |
| Save an idea before choosing a channel and find it again. | [Find draft content](pipelines/00017-find-drafts/intent.md) |
| Write once, tailor each channel's copy and recover from a delivery problem. | [Web publishing](pipelines/00009-web-publishing/intent.md), building on [one-account publishing](pipelines/00011-web-publishing-one-account/intent.md) |
| Check one organization's schedule, and see when another needs you. | [One organization](pipelines/00028-one-organization/intent.md) |
| Account for work published outside Postwhere, then plan the next manual task. | [Manual records](pipelines/00019-manual-records/intent.md) followed by [manual reminders](pipelines/00020-manual-reminders/intent.md) |
| Find related work across dates and channels. | [Tags](pipelines/00021-tags/intent.md) |

Fixed times are enough to test this workflow. [Posting slots](pipelines/00007-posting-slots/intent.md) and [team review policies](pipelines/00006-team-review/intent.md) have separate intents.

### Success

Test publishing across multiple profiles and organizations for one month, including work published manually. Reconcile every planned publication with its destination.

- Every outcome is known.
- Nothing goes out twice.
- Nothing an agent submits goes out without human approval.
- Team members cannot discover personal work through schedules, labels or counts.
