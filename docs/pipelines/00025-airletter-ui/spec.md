# Spec 00025 — Airletter for the existing web UI

## Decisions

### D1 — Refactor the existing presentation

The operator chose to apply the new design to what Postwhere currently offers. Existing screens, routes, actions and permissions remain the product scope. The broader redesign ideas in #94 do not add requirements to this unit.

The publishing logic and its API calls stay in the current components and helpers. The visual refactor must preserve pending edits, unconfirmed submissions, approval gates, confirmations and visible delivery outcomes.

### D2 — Use the selected Airletter identity and system appearances

The operator selected the identity in [DESIGN.md](../../../DESIGN.md). Use the supplied static wordmark in the header and the small plane for the favicon. Light surfaces use the selected blue and dark lettering; dark surfaces use the soft blue and pale lettering on midnight.

The existing system appearance setting chooses the treatment. No new account preference or theme store is needed.

### D3 — Use the December 28 publishing desk

The operator chose Today and Schedule as the main navigation, profile filters, three priority cards, Up next and a dedicated composer. The account menu leads to organization settings. Use the demo's dimensions, typography and responsive layouts. Cards use real writing. The operator chose the demo’s profile marks and cover illustrations. Typographic covers remain the fallback.

Today presents work that already exists. It introduces no new workflow, state or API. Follow-ups, campaigns, media and the prototype's review step remain outside this work.

### D4 — Serve the static artwork from one canonical directory

Move the static SVGs to Web's public brand directory and point the design reference there. The preview and motion studies stay in the documentation directory. This avoids separate editable copies of each static mark.

Web's standalone image must copy the public directory so the same artwork works from source and in the deployed image.

### D5 — Order the existing work on Today

Show up to three priority and draft cards. Fill them from requests still open for approval, due reminders, unknown outcomes, recent failures, expired requests and drafts, in that order. Count any remaining items needing attention and link to Schedule. Up next shows up to three upcoming items. Open them on Schedule so a change to the top three cannot remove an open form. Schedule keeps the full waiting list, finished work and older history. Both screens use the existing organization requests. Drafts load independently so a failed request cannot hide the schedule.

A card opens the relevant schedule row or the saved draft. It never approves, publishes or retries anything. The selected profile passes through to new writing. If several organizations are in view, ask which one owns the new writing before opening the composer. Channel and member settings stay scoped to that organization.

### D6 — Match artwork to existing records

Read optional artwork from the organization metadata already returned by Auth. Each entry in `artwork` uses a profile ID for a logo or a content ID for a cover. Its `file` is a basename under Web’s static `/artwork/` directory. An optional integer `order` puts marked profiles first in the selectors. Other profiles keep their API order. Set `fit` to `contain` to keep an illustration intact. Use only artwork suitable for everyone who can reach the site. Supply the files at deployment and keep private examples out of Git.

A direct organization link shows its own profile filters. The All organizations link returns to the combined view. Choosing a filter in the combined view keeps the other filters available when opening Schedule.

Use the profile name and mark when exactly one profile contains all selected channels. Show the organization for ambiguous or unassigned work. A broken or missing image falls back to initials or a typographic cover. Images decorate Web only. They never go to a publishing provider.

### D7 — Make the desk useful after publishing

The operator chose configurable profile avatars, recent publications on a quiet Today, designed covers for text and the demo’s published detail layout. These are presentation changes. No image is attached to a post and no work is published by opening a card.

### D8 — Reuse the organization’s settings and the schedule

Owners and admins can choose a JPEG, PNG or WebP of up to 5 MB. Web crops the center square to a 128 px JPEG and saves the thumbnail under the profile ID in the organization’s `avatars` metadata through Auth. Removing it restores the deployment logo or initials. Deleting a profile does not remove its thumbnail from Auth. Remove the photo first to clear it. Keep deployment artwork and unrelated settings when changing a photo. Read the latest settings before saving. Two concurrent saves to organization metadata can still overwrite each other because Auth updates it as a whole. Auth sends those thumbnails again each time the desk refreshes its organization list. Revisit storage if the thumbnails make the organization list slow or concurrent editing becomes common.

If no item needs action, show a separate Recently published section above any drafts. Use up to three published items from the existing week of schedule history, newest planned time first. Keep each channel’s publication separate, even when two posts have the same text. The time shown is the planned time. The list cannot establish an exact delivery time. Keep the content’s cover stable when filtering. The published record shows the full text, destination, status, available link and history without inventing follow-ups or statistics.

## Follow-ups

- When revisiting account connections, return to Channels after a successful connection so the operator can verify the result. [#117](https://github.com/mempipe/postwhere/issues/117) covers Mastodon and Threads.
- When updating how Web describes a publication, use one expiry label and color across Today, Schedule and History. [#118](https://github.com/mempipe/postwhere/issues/118) covers the deadline boundary. The approval rules stay the same.
