---
status: in-progress
---

# Intent 00023 — Publishing to several channels at once

## Problem

An operator often has the same news for several channels. The web composer sends to one channel at a time, so they write or paste the text again for each one. That is slow, and it is easy to miss a channel or to send one team's news to another team's channel.

The same text rarely suits every channel. One may need a shorter version, or a different link or tone. The same time may not suit every channel either. Today the operator has to keep track of those versions and times outside Postwhere.

[Publishing profiles](../00016-publishing-profiles/intent.md) narrow the composer to one team's channels, but the operator still has to go through them one by one.

Draft [intent 00009](../00009-web-publishing/intent.md) describes publishing in the web UI in full. This intent splits off writing for several channels, so it can be approved and built while the rest of 00009 stays a draft.

## Proposed outcome

On the organization's page, an operator can write once and:

- choose several channels that can publish, from one profile or from the whole organization
- change the text for any of those channels, without changing it for the others
- publish to all of them now, or schedule them all for one time
- give any of those channels its own time, without changing it for the others
- see each chosen channel with its exact text and time before anything is created

Each channel then has its own publication in the list, with its own state. A failure at one channel does not stop or change the others.

If only some of the publications could be created, or an answer was lost, the operator can tell which channels are done and which are not. Finishing the rest never creates a second publication for a channel that already has one.

An operator who publishes to one channel does it as easily as before.

## Affected users and systems

People who publish the same news to several channels; the web composer and the API that creates publications.

## Constraints

- Each publication keeps its own copy of the text, and `content_id` groups the ones made from the same writing, per [00002 D2](../00002-publication-contract/spec.md).
- A repeated or resent submission creates no second publication, per [00002 D5](../00002-publication-contract/spec.md).
- These stay with 00009: editing, retrying and resolving a publication after it is created, and seeing why a channel would refuse a text before it is created.
- Finding saved drafts belongs to [00017](../00017-find-drafts/intent.md). Media and channel limits belong to [00005](../00005-media-capabilities/intent.md).
- Agents keep creating one publication at a time.
- No test or demonstration sends a real post.

## Open questions

None.
