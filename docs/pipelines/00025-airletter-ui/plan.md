# Plan 00025 — Airletter for the existing web UI

## Standing

The operator approved all eight decisions and accepted the Airletter refactor in [#116](https://github.com/mempipe/postwhere/pull/116). The private preview runs the merged build. The [two follow-ups](spec.md#follow-ups) remain open.

## Changes

- [x] Use the selected wordmark and favicon in Web and its production image. Keep the midnight header in both system appearances.
- [x] Show priority cards and upcoming work on Today. Group Schedule by local date. Keep the combined schedule on `/my-view` and organization records on their existing routes.
- [x] Open writing on its own screen. Preserve unfinished text when returning to publications. Keep the same approval, submission and recovery actions.
- [x] Put administration under the account menu. Update the README and product links.
- [x] Compare desktop and phone screenshots with the December 28 demo and check the deployed preview.
- [x] Display the supplied profile marks and cover illustrations. Check the same identities after filtering, in the composer and on Schedule. Verify fallbacks and redeploy the private preview.
- [x] Let managers choose or remove a profile photo. Verify persistence, permissions and fallback initials.
- [x] Surface recent publications when the attention queue is clear. Keep draft access and existing publishing controls.
- [x] Use consistent illustrated covers for text and a responsive published record with links to the live post and history.
- [x] Check phone and desktop layouts in both appearances and update the private preview.

## Verification

- CI passed on the [merged revision](https://github.com/mempipe/postwhere/commit/92b8ee43cc416992b8099c2396600949f72c3109). After the update, `docker inspect` reported a healthy app and `worker health` passed. HTTPS checks with `curl` confirmed that Web served the updated styles and all twelve brand and artwork files matched their sources. Read-only PostgreSQL checks found no changes to posts, attempts, reminders, writing, drafts, channels or profiles during the update.
- `pnpm --filter @postwhere/web typecheck` passed. `pnpm --filter @postwhere/web test` passed all 132 tests, including priority selection, local date grouping, ambiguous channel membership, profile ordering, avatar metadata, recent work and artwork paths.
- `docker compose build app` with the standalone file and a private preview override passed. The separate test installation used that image and synthetic data. The preview retained its existing volumes. `docker inspect` confirmed that both installations used the same image for the original comparison.
- `node smoke.mjs` in the disposable test directory passed in Chrome. It opened the approval, manual reminder and unknown outcome from Today. It checked profile selection, draft loading, saving, tag filtering, unfinished writing, keyboard access to settings, owner and member access, and a draft request failure. Dropping a successful scheduling response locked the editor. Resending used the same body and key and produced one publication, which was then cancelled.
- The same check measured horizontal overflow on Today, Schedule, publications, the composer and both settings screens at 320, 375, 390, 570, 600, 768, 816, 960, 1200 and 1440 pixels. All fit.
- `LIVE=1 node capture.mjs` signed in through the private HTTPS address. `node gallery.mjs` verified the twelve images of Today, Schedule and the composer in both appearances at 1200 × 1100 and 390 × 844. These checks used the typographic fallback.
- `node direct.mjs` signed in through an organization link, checked the three profile names and card titles, compared the six served files byte for byte with the local assets, returned to all organizations and opened the composer with a profile selected.
- `node verify-art.mjs` compared the demo with the private preview in Chrome at 1200, 768 and 390 px. Each cover and avatar matched the reference dimensions. Some pixel values differed. It checked filters, Schedule, the composer, settings, both appearances and image failures. Today fit from 320 to 1440 px.
- `node records.mjs` in the isolated installation checked image validation, owner upload and removal, reload, member visibility and Auth’s refusal of a member update. It substituted two published records in the browser to check the quiet desk, details, links and history at six widths from 320 to 1200 px in both appearances.
- `node quiet.mjs` used two distinct published records with identical text in the disposable database. Each card opened the correct record and provider link on an emulated phone. No real provider was contacted.
- On a separate standalone build, `node review.mjs` checked the overflow link, Up next destinations, browser history after filtering, and writing across organization settings. It interrupted a scheduling request, opened settings, went back and compared the original request body and key with the resend. `node drafts.mjs` simulated a failed second page of drafts and an organization with no channels. The first three cards remained visible, profile names matched across views and setup links kept the writing on return. The updated `node smoke.mjs` passed at all ten widths.
- `node round2.mjs` passed in Chrome. It opened Schedule after selecting one organization, held a second draft page back, failed a refresh, checked both recovery options on an expired approval and advanced the clock a day before refreshing Today. `node cover.mjs` confirmed a 200 × 300 SVG stayed in a 393 × 210 cover at 1200 px and drafts stayed visible during a delayed refresh.
- `node partial.mjs` simulated 101 drafts, changed the first page and returned HTTP 503 for the second. Today showed the new first card and a warning. Cover initials kept their dark background in dark appearance. The expired approval guidance fit at 320 px. With 100 unassigned drafts and one matching draft on the next page, `node filtered.mjs` verified that the card stayed visible while that page refreshed.

## Limits

The browser scripts and screenshots are local to the preview host. The unit tests are in Web. Repeat the browser check with two organizations, a named profile, three drafts, one approval, a due reminder, an unknown outcome and a scheduled publication. No browser testing dependency was added. Add a maintained browser suite if more flows depend on navigation between these screens.

Phone sizes were emulated. Physical devices, screen readers, other browser engines, very large lists and real provider delivery were not tested. Covers are typography and decorative artwork. Nothing is attached to a post. The comparison used a separate organization with three profiles, three test channels without credentials and three posts awaiting approval. The examples are external to the image and must be supplied separately on another installation. The static artwork moved under Web's public directory. External consumers of the previous paths could not be checked.
