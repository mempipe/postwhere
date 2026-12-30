---
status: in-progress
---

# Intent 00021 — Find related work with tags

## Problem

A team publishes tutorials across several dates and channels. Writers want to find the onboarding tutorials together without setting up a campaign or adding hashtags to the public copy.

## Proposed outcome

An operator can label the same piece of content with both **Onboarding** and **Tutorial**. They can use either tag to find that content and its related publications across channels and dates. An advanced guide tagged only **Tutorial** stays out of the **Onboarding** results.

Removing **Onboarding** leaves **Tutorial** in place. Untagged content can still be scheduled and published.

Posts that a person publishes by hand get tags too, and so do the [reminders](../00020-manual-reminders/intent.md) to publish them. The same filter finds them beside the publications.

An agent can tag the posts it submits.

## Affected users and systems

Writers and teammates finding related drafts, schedules and history in Web and through the API. Agents submitting posts.

## Constraints

- Tags are internal labels. Changing one leaves public copy, publication snapshots, delivery times and approvals untouched under [00002 D1 and D2](../00002-publication-contract/spec.md).
- Tags belong to an organization. The same text in another organization reveals no work or counts across the [ownership boundary](../00002-publication-contract/spec.md).
- Filtering by tag must work without [campaigns](../00022-campaigns/intent.md), briefs, date ranges or results.

## Open questions

None.
