---
status: in-progress
---

# Intent 00027 — Recognize expired approvals

## Problem

An expired approval has different labels or colors across Today, Schedule and History. An operator may think approval is still possible. See [#118](https://github.com/mempipe/postwhere/issues/118).

## Proposed outcome

At and after the deadline, all three views show the same Expired label and color for the current status. The operator can change the time or cancel. Moving the deadline into the future makes approval available again.

## Affected users and systems

People reviewing agent submissions in Web.

## Constraints

Preserve publication states, approval rules and past activity entries. Test the deadline boundary and both appearances.

## Open questions

None.
