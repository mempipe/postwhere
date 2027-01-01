# Spec 00025 — Airletter for the existing web UI

## Decisions

### D1 — Refactor the existing presentation

The operator chose to apply the new design to what Postwhere currently offers. Existing screens, routes, actions and permissions remain the product scope. The broader redesign ideas in #94 do not add requirements to this unit.

The publishing logic and its API calls stay in the current components and helpers. The visual refactor must preserve pending edits, unconfirmed submissions, approval gates, confirmations and visible delivery outcomes.

### D2 — Use the selected Airletter identity and system appearances

The operator selected the identity in [DESIGN.md](../../../DESIGN.md). Use the supplied static wordmark in the header and the small plane for the favicon. Light surfaces use the selected blue and dark lettering; dark surfaces use the soft blue and pale lettering on midnight.

The existing system appearance setting chooses the treatment. No new account preference or theme store is needed.

### D3 — Adapt the Publishing desk demo to existing work

Proposed: awaiting operator approval.

The operator chose the Publishing desk demo as the UI reference. Use the December 28 desktop and phone layouts, including the midnight header, pale wordmark, date and time zone, compact navigation, cards and schedule rows. The header stays dark in both appearances. System appearance sets the rest of the page. Use Web's existing shell, stylesheet and system fonts.

- Organizations and My view keep their own routes. The account menu holds the signed-in email and Sign out. The organization list shows slugs. Full IDs remain on organization pages.
- An organization's page shows drafts and the schedule first. Same-page links reach channel and member settings. The API keys link is for owners.
- Drafts and organizations use decorative covers. They repeat by position and carry no information about the content. No artwork is attached to a post.
- “Post here” opens the existing composer in place. Profile and channel choices sit next to the text, tags and timing on desktop and above them on phones. Going back leaves the form mounted. An unanswered submission keeps the form locked and its recovery controls visible.
- Schedule rows show time, post text, destination and status. Expand one for the full destination, time with zone, details and actions. My view keeps its waiting and finished groups. Filtering by organization and profile uses the same rules as before.

The demo also shows future workflows. This unit uses the existing drafts, organizations and schedule. It adds no demo data or new publishing step.

### D4 — Serve the static artwork from one canonical directory

Proposed: awaiting operator approval.

Move the static SVGs to Web's public brand directory and point the design reference there. The preview and motion studies stay in the documentation directory. This avoids separate editable copies of each static mark.

Web's standalone image must copy the public directory so the same artwork works from source and in the deployed image.
