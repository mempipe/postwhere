# Spec 00025 — Airletter for the existing web UI

## Decisions

### D1 — Refactor the existing presentation

The operator chose to apply the new design to what Postwhere currently offers. Existing screens, routes, actions and permissions remain the product scope. The broader redesign ideas in #94 do not add requirements to this unit.

The publishing logic and its API calls stay in the current components and helpers. The visual refactor must preserve pending edits, unconfirmed submissions, approval gates, confirmations and visible delivery outcomes.

### D2 — Use the selected Airletter identity and system appearances

The operator selected the identity in [DESIGN.md](../../../DESIGN.md). Use the supplied static wordmark in the header and the small plane for the favicon. Light surfaces use the selected blue and dark lettering; dark surfaces use the soft blue and pale lettering on midnight.

The existing system appearance setting chooses the treatment. No new account preference or theme store is needed.

### D3 — Use the December 28 publishing desk

The operator chose Today and Schedule as the main navigation, profile filters, three priority cards, Up next and a dedicated composer. The account menu leads to organization settings. Use the demo's dimensions, typography and responsive layouts. Cards use real writing and typographic covers until the product supports attached media.

Today presents work that already exists. It introduces no new workflow, state or API. Follow-ups, campaigns, media and the prototype's review step remain outside this work.

### D4 — Serve the static artwork from one canonical directory

Proposed: awaiting operator approval.

Move the static SVGs to Web's public brand directory and point the design reference there. The preview and motion studies stay in the documentation directory. This avoids separate editable copies of each static mark.

Web's standalone image must copy the public directory so the same artwork works from source and in the deployed image.

### D5 — Order the existing work on Today

Proposed: awaiting operator approval.

Show up to three cards. Fill them from requests for approval, due reminders, unknown outcomes, recent failures, then drafts, in that order. Up next shows up to three upcoming items. Schedule keeps the full waiting list, finished work and older history. Both screens use the existing organization requests. Drafts load independently so a failed request cannot hide the schedule.

A card opens the relevant schedule row or the saved draft. It never approves, publishes or retries anything. The selected profile passes through to new writing. If several organizations are in view, ask which one owns the new writing before opening the composer. Channel and member settings stay scoped to that organization.
