---
status: in-progress
---

# Intent 00020 — Remember to publish by hand

## Problem

I can schedule the Threads version of an announcement, but I still need to publish another version myself. If that step lives in a separate checklist, I can miss it or assume it went out automatically.

## Proposed outcome

The operator can plan a manual post with its intended destination, copy and time. Beside an automatic publication, the schedule makes it clear which action a person must take. When it is due, the operator can find the copy and the destination.

If the operator returns late, the item still needs attention. They can change its time, cancel it or finish it by [recording the live post](../00019-manual-records/intent.md). The team sees the result once.

## Affected users and systems

Operators who publish by hand, teammates checking the schedule, Web and API.

## Constraints

- Reaching the planned time never sends the content or implies success.
- A reminder cannot bypass [human approval of an agent's work](../00010-agent-access/spec.md) or trigger an automatic retry of an [uncertain outcome](../00002-publication-contract/spec.md).
- The schedule is enough for the first reminder. External notifications and general task management are outside this intent.

## Open questions

None.
