---
status: draft
---

# Intent 00030 — Publish to a LinkedIn profile

## Problem

A person who posts to their own LinkedIn profile copies the text there by hand. Postwhere can only remind them and record the post afterwards, so a planned post waits until they are at a computer.

LinkedIn gives access for [60 days](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow). Most apps cannot renew it without the person, unlike Threads, whose access Postwhere renews by itself. A post planned for after that day would fail, and the person would learn of it too late.

## Proposed outcome

- An owner or admin connects a LinkedIn profile. It works like any other channel: in profiles, in the composer beside other channels, and in Schedule.
- A member publishes text to it, now or at a planned time, and sees the result. A published post links to the post on LinkedIn. A link in the text stays readable.
- The text on LinkedIn is the text that was written, with characters such as `(`, `#` and `_` unchanged.
- People can see when LinkedIn access ends, and are told while there is still time to connect again. Planning a post for after that day says so.
- Connecting again keeps the channel, its history and its planned posts.
- An operator can learn, before connecting, what they need to set up at LinkedIn.

This is true when the operator has connected their own profile, published one post now and one at a planned time, and checked both on LinkedIn. Access that has ended, and a request LinkedIn does not answer, are tested with a stand-in for LinkedIn.

## Affected users and systems

Members who write and plan posts, and owners and admins who connect accounts. Web, API, Worker, PostgreSQL and LinkedIn's API.

## Constraints

- An uncertain publish is never repeated automatically, per [publication contract D4](../00002-publication-contract/spec.md).
- Access to an account is never stored in plain text, returned by API or logged.
- Each operator uses their own LinkedIn app. Postwhere works unchanged without one.
- Posting uses only the access LinkedIn gives without a review. Company pages need one, and belong to [#129](https://github.com/mempipe/postwhere/issues/129).
- LinkedIn retires each version of its API, after a year or more. Moving to a newer one must be a small change.
- Images, video and checking the length of a text belong to [00005](../00005-media-capabilities/intent.md). Mentions, comments and results are out of scope.
- No test or demonstration sends a real post. The operator sends the two posts above.

## Open questions

- Can the self-serve access use LinkedIn's current [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api), or only the older one it replaces?
- Can a copy of Postwhere at `localhost` connect, or does it need an HTTPS address, as Threads does?
- How long before access ends should Postwhere tell people, and where?
