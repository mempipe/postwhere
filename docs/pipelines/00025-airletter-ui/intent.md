---
status: in-progress
---

# Intent 00025 — Apply Airletter to the existing web UI

## Problem

Postwhere has its publishing features, but Web still uses its earlier generic presentation. The selected [Airletter identity](../../../DESIGN.md) is preserved as artwork and has not been applied to the application.

The operator asked to refactor what Postwhere currently offers into the new design. This is the next piece of work; it does not wait for deployment or the month-long trial in [#94](https://github.com/mempipe/postwhere/issues/94).

## Proposed outcome

The existing screens form one coherent Airletter application on desktop and phone:

- The header and favicon use the selected Postwhere artwork with appropriate accessible names.
- Page layout, typography, forms, buttons, lists, status labels and notices share the new visual treatment.
- Light and dark appearances follow the selected colors and remain readable.
- People can still sign in, manage their organizations and accounts, prepare and find writing, publish or schedule, act on approvals and delivery problems, and plan or record manual posts.
- Existing loading, error, confirmation and unconfirmed-submission states remain visible and usable. Keyboard focus and phone layouts work throughout.

This is true when the current publishing and administration flows work in the refactored UI, with visual checks at desktop and phone widths in both appearances.

## Affected users and systems

Operators and organization members; Web and its existing brand assets.

## Constraints

- Apply [DESIGN.md](../../../DESIGN.md), including the static header wordmark and distinct light and dark artwork.
- This unit changes the presentation of existing capabilities. It adds no calendar, Today workflow, media support, publishing provider or automation.
- Preserve current routes, API requests, organization boundaries, role permissions, publication states and recovery rules. Web remains an ordinary API client.
- Preserve the current system-color-scheme behavior. Use existing functionality for composing, schedules, profiles, drafts, tags, history and manual work.
- Keep private product names, real accounts and credentials out of screenshots and review evidence. Use disposable fixtures for publishing checks.

## Open questions

None.
