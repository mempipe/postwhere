---
status: in-progress
---

# Intent 00016 — Publishing profiles

## Problem

An operator publishes for several teams. Each team has several accounts. Picking from a list of networks each time makes it easy to use the right network and the wrong account.

## Proposed outcome

An operator can group channels under a named profile in their organization. If support and marketing share an organization, choosing the support profile shows only its channels. The operator can check the exact accounts and their availability before publishing.

Changing the grouping leaves scheduled publications pointed at the accounts the operator chose. An operator with one channel can still publish without setting up a profile.

## Affected users and systems

People managing one or more identities, the web composer and the API that lists channels.

## Constraints

- A profile groups channels within one organization. Membership and permissions stay with the organization under [00002 D6 and D7](../00002-publication-contract/spec.md).
- Use the channel's existing handle and status under [00004 D2](../00004-provider-delivery/spec.md).
- A profile alone cannot keep personal work private from members of the same organization. Use a separate personal organization for that.
- [Web publishing](../00009-web-publishing/intent.md) owns creating and editing publications for several channels.

## Open questions

None.
