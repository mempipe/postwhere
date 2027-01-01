# Spec 00025 — Airletter for the existing web UI

## Decisions

### D1 — Refactor the existing presentation

The operator chose to apply the new design to what Postwhere currently offers. Existing screens, routes, actions and permissions remain the product scope. The broader redesign ideas in #94 do not add requirements to this unit.

The publishing logic and its API calls stay in the current components and helpers. The visual refactor must preserve pending edits, unconfirmed submissions, approval gates, confirmations and visible delivery outcomes.

### D2 — Use the selected Airletter identity and system appearances

The operator selected the identity in [DESIGN.md](../../../DESIGN.md). Use the supplied static wordmark in the header and the small plane for the favicon. Light surfaces use the selected blue and dark lettering; dark surfaces use the soft blue and pale lettering on midnight.

The existing system appearance setting chooses the treatment. No new account preference or theme store is needed.

### D3 — Share the visual system through the existing shell and stylesheet

Proposed: awaiting operator approval.

Use Web's existing Shell and global CSS for the common layout, typography, controls, lists, notices and states. Keep the familiar screen content and apply the same treatment to organization, publishing, sign-in and recovery screens. Add no component library or remote font dependency for this visual refactor.

The shell provides clear navigation and keyboard access. Forms and lists reflow on phones without hiding actions or outcome details.

The organization's publishing section comes before channel and member administration. Same-page links reach the existing sections without adding routes, requests or navigation state. Section targets are focusable for keyboard users.

### D4 — Serve the static artwork from one canonical directory

Proposed: awaiting operator approval.

Move the static SVGs to Web's public brand directory and point the design reference there. The preview and motion studies stay in the documentation directory. This avoids separate editable copies of each static mark.

Web's standalone image must copy the public directory so the same artwork works from source and in the deployed image.
