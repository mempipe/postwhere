---
status: in-progress
---

# Intent 00017 — Find draft content

## Problem

I can save a piece of writing before I know where to publish it. The API can retrieve it if I kept its ID. When I come back to plan the week, I have no list from which to pick up that work.

## Proposed outcome

Save a feature announcement without choosing a channel or time. Open Postwhere in another session, find the draft among the organization's unfinished writing and continue editing it without supplying an ID. Use it as the source of a publication without retyping it.

If the writer has already picked channels or times, or gave a channel its own text, the draft keeps those too. They return with the draft, and can still be changed before anything is published.

The operator can tell which pieces have no publication yet. Saving a draft alone never queues a delivery.

## Affected users and systems

Writers and team members returning to saved content, Web and the content API.

## Constraints

- A draft here is source content, with the channels, texts and times planned for it. The plan is not a publication. Keep the [content and publication distinction in 00002 D1 and D2](../00002-publication-contract/spec.md). Later edits to the source leave each publication's text intact.
- An agent submission awaiting approval remains visible for human review under [00010 D4](../00010-agent-access/spec.md).
- Only authorized members can see the organization's drafts in Web. Choosing a profile, tag or campaign is optional.

## Open questions

None.
