---
status: in-progress
---

# Intent 00026 — Verify a connected account

## Problem

After connecting Mastodon or Threads, an operator lands on publications and must reopen settings to check the channel. See [#117](https://github.com/mempipe/postwhere/issues/117).

## Proposed outcome

After a successful connection, the operator sees Channels in the same organization's settings with the current status. A signed-out return or missing or invalid state explains where to start again. A refusal still shows the error.

## Affected users and systems

Operators connecting accounts in Web.

## Constraints

Submit the authorization code once. Clear the pending connection on success. Verify with disposable accounts and simulated provider responses.

## Open questions

None.
