---
status: in-progress
---

# Intent 00030 — Publish to LinkedIn profiles and pages

## Problem

A person who posts as themselves on LinkedIn, or as their company on its page, copies each text there by hand. Postwhere can only remind them and record the post afterwards, so a planned post waits for somebody to publish it.

LinkedIn gives the two different access. Posting to your own profile needs no review that its guides mention. Posting to a page needs [an application LinkedIn approves](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review), open only to registered legal organizations for commercial use. LinkedIn does not say how long that takes.

Access lasts [60 days](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow). Most apps cannot renew it without the person, unlike Threads, whose access Postwhere renews by itself. A post planned for after that day would fail, and people would learn of it too late.

## Proposed outcome

- An owner or admin connects their LinkedIn profile, or a page they may post to. Someone who manages several pages chooses which ones.
- Each is a channel like any other: in profiles, in the composer beside other channels, and in Schedule. It is always clear whether a post goes out as the person or as the company.
- A member publishes text, now or at a planned time, and sees the result with a link to the post on LinkedIn. A link in the text stays readable.
- The text on LinkedIn is the text that was written, with characters such as `(`, `#` and `_` unchanged.
- People can see when LinkedIn access ends, and are told while there is still time to connect again. Planning a post for after that day says so.
- Connecting again keeps the channel, its history and its planned posts.
- A person who may no longer post to a page sees that as the reason a post failed.
- An operator can learn, before connecting, what to set up at LinkedIn for profiles and for pages.

This is true when the operator has published one post now and one at a planned time to their own profile, and the same to a page they manage, and checked all four on LinkedIn. Access that has ended, a lost page role, and a request LinkedIn does not answer are tested with a stand-in for LinkedIn.

## Affected users and systems

Members who write and plan posts, and owners and admins who connect accounts. Web, API, Worker, PostgreSQL and LinkedIn's API.

## Constraints

- Profiles do not wait for pages. Either can be set up without the other, and profiles can be used while LinkedIn reviews the application for pages.
- An uncertain publish is never repeated automatically, per [publication contract D4](../00002-publication-contract/spec.md).
- Access to an account is never stored in plain text, returned by API or logged.
- Each operator uses their own LinkedIn apps. Postwhere works unchanged without one.
- Postwhere reads and keeps only what it needs to connect an account and post to it. LinkedIn [limits how long](https://learn.microsoft.com/en-us/linkedin/marketing/restricted-use-cases) an app may keep a member's data.
- LinkedIn retires each version of its API, after a year or more. Moving to a newer one must be a small change.
- Images, video and checking the length of a text belong to [00005](../00005-media-capabilities/intent.md). Mentions, comments and results are out of scope.
- No test or demonstration sends a real post. The operator sends the four posts above.

## Open questions

- Can access given without a review use LinkedIn's current [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api), or only the older one it replaces?
- Can a copy of Postwhere at `localhost` connect, or does it need an HTTPS address, as Threads does?
- How long may Postwhere keep the name of a connected person, which it shows on their channel and posts?
- How long before access ends should Postwhere tell people, and where?
