---
status: in-progress
---

# Intent 00019 — Record a post published by hand

## Problem

A team member published an announcement on a network Postwhere cannot publish to. Their teammates need to know where it went live so nobody posts it again. Today a person can supply a post reference only to resolve an uncertain delivery.

## Proposed outcome

A member can record a post they made outside Postwhere, including the destination account, what they published, when and the public link. Another member can find that record in the organization's history and see who reported it. They can distinguish it from a delivery Postwhere confirmed.

Recording the link neither sends the text nor creates a second delivery attempt.

## Affected users and systems

People posting on external networks, teammates checking history, Web and API.

## Constraints

- Keep reported evidence distinct from provider confirmation. Do not manufacture a failed or unknown attempt to record a manual post.
- The [publication contract, 00002 D1, D3, D4 and D8](../00002-publication-contract/spec.md), still governs channels, states, uncertain outcomes and supported providers. Any change to that contract needs an explicit decision before implementation.
- This covers a person's report only. An agent's permissions stay as defined in [00010 D4](../00010-agent-access/spec.md).
- Planning future manual work belongs to [00020](../00020-manual-reminders/intent.md).

## Open questions

None.
