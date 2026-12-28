---
status: in-progress
---

# Intent 00024 — Fixing a publication from the web UI

## Problem

When a publication needs a change, or goes wrong, the web UI can only cancel or approve it.

- **Waiting.** A mistake in the text or the time means cancelling the publication and writing it again. An agent's draft with one wrong word has to be rejected, or approved as it is.
- **Failed.** The operator sees why it failed, but has to write it again as a new publication. The failed one stays in the list, with nothing to say it was dealt with.
- **Outcome unknown.** The operator can check the account and learn what happened, but cannot tell Postwhere. The publication stays unknown for good.

One submission can now create publications for several channels, so there is more to put right at once.

Draft [intent 00009](../00009-web-publishing/intent.md) describes publishing in the web UI in full. This intent splits off what happens after a publication is created, so it can be approved and built while the rest of 00009 stays a draft.

## Proposed outcome

In the organization's list of publications, a member can:

- change the text or the time of a publication that is scheduled or awaiting approval
- change the text of a failed publication, and send it again now or at a new time
- settle an unknown outcome, either with the link to the post they found, or by confirming that nothing was posted

Changing one publication leaves the others made from the same writing as they are. Changing an agent's draft does not approve it.

A failed publication that is sent again stays one publication, and shows its new state. A repeated click or a lost answer never sends it twice.

Before confirming that nothing was posted, the member is told to check the account, because sending the text again after a wrong answer posts it twice.

If a publication moved on while the member was changing it, such as by going out, nothing is changed. The member is told where it is now. The list's own refresh never discards what they are typing.

## Affected users and systems

Members who publish or review agents' drafts; the web UI, and the API that settles an unknown outcome.

## Constraints

- The states and what each allows stay as [00002 D3](../00002-publication-contract/spec.md) and [00010 D4](../00010-agent-access/spec.md) define them. A publication that is preparing or publishing cannot be edited, and a published one never changes.
- An unknown outcome is never sent again until a person settles it, per [00002 D4](../00002-publication-contract/spec.md).
- An API key still cannot edit, retry or settle a publication, per [00010 D4](../00010-agent-access/spec.md).
- These stay with 00009: seeing why a channel would refuse a text before it is sent, and acting on several publications in one step.
- Recording a post that Postwhere never tried to send belongs to [00019](../00019-manual-records/intent.md).
- No test or demonstration sends a real post.

## Open questions

None.
