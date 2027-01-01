# Plan 00025 — Airletter for the existing web UI

## Standing

Built on #116 and deployed to an isolated preview. Awaiting operator review of D4, D5, D6 and the result. The intent remains in progress.

## Changes

- [x] Use the selected wordmark and favicon in Web and its production image. Keep the midnight header in both system appearances.
- [x] Show priority cards and upcoming work on Today. Group Schedule by local date. Keep the combined schedule on `/my-view` and organization records on their existing routes.
- [x] Open writing on its own screen. Preserve unfinished text when returning to publications. Keep the same approval, submission and recovery actions.
- [x] Put administration under the account menu. Update the README and product links.
- [x] Compare desktop and phone screenshots with the December 28 demo and check the deployed preview.
- [x] Display the supplied profile marks and cover illustrations. Check the same identities after filtering, in the composer and on Schedule. Verify fallbacks and redeploy the private preview.

## Verification

- `pnpm --filter @postwhere/web typecheck` passed. `pnpm --filter @postwhere/web test` passed all 129 tests, including priority selection, local date grouping, ambiguous channel membership, profile ordering and artwork paths.
- `docker compose build app` with the standalone file and a private preview override passed. The separate test installation used that image and synthetic data. The preview retained its existing volumes.
- Before adding the custom illustrations, `node smoke.mjs` in the disposable test directory passed in Chrome. It opened the approval, manual reminder and unknown outcome from Today. It checked profile selection, draft loading, saving, tag filtering, unfinished writing, keyboard access to settings, owner and member access, and a draft request failure. Dropping a successful scheduling response locked the editor. Resending used the same body and key and produced one publication, which was then cancelled.
- The same check measured horizontal overflow on Today, Schedule, publications, the composer and both settings screens at 320, 375, 390, 570, 600, 768, 816, 960, 1200 and 1440 pixels. All fit.
- `LIVE=1 node capture.mjs` signed in through the private HTTPS address. `node gallery.mjs` verified the twelve images of Today, Schedule and the composer in both appearances at 1200 × 1100 and 390 × 844. These checks used the typographic fallback.
- `node direct.mjs` signed in through an organization link, checked the three profile names and card titles, compared the six served files byte for byte with the local assets, returned to all organizations and opened the composer with a profile selected.
- `node verify-art.mjs` compared the demo with the private preview in Chrome at 1200, 768 and 390 px. Each cover and avatar matched the reference dimensions. Some pixel values differed. It checked filters, Schedule, the composer, settings, both appearances and image failures. Today fit from 320 to 1440 px.

## Limits

The browser scripts and screenshots are local to the preview host. The unit tests are in Web. Repeat the browser check with two organizations, a named profile, three drafts, one approval, a due reminder, an unknown outcome and a scheduled publication. No browser testing dependency was added. Add a maintained browser suite if more flows depend on navigation between these screens.

Phone sizes were emulated. Physical devices, screen readers, other browser engines, very large lists and real provider delivery were not tested. Covers are typography and decorative artwork. Nothing is attached to a post. The comparison used a separate organization with three profiles, three test channels without credentials and three posts awaiting approval. The examples are external to the image and must be supplied separately on another installation. The static artwork moved under Web's public directory. External consumers of the previous paths could not be checked.
