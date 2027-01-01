# Plan 00025 — Airletter for the existing web UI

## Standing

Built on #116 and deployed to an isolated preview. Awaiting operator review of D4, D5 and the result. The intent remains in progress.

## Changes

- [x] Use the selected wordmark and favicon in Web and its production image. Keep the midnight header in both system appearances.
- [x] Show priority cards and upcoming work on Today. Group Schedule by local date. Keep the combined schedule on `/my-view` and organization records on their existing routes.
- [x] Open writing on its own screen. Preserve unfinished text when returning to publications. Keep the same approval, submission and recovery actions.
- [x] Put administration under the account menu. Update the README and product links.
- [x] Compare desktop and phone screenshots with the December 28 demo and check the deployed preview.

## Verification

- `pnpm --filter @postwhere/web typecheck` passed. `pnpm --filter @postwhere/web test` passed all 126 tests, including priority selection and local date grouping.
- `docker compose build app` with the standalone file and a private preview override passed. The separate test installation used that image and synthetic data. The preview retained its existing volumes.
- `node smoke.mjs` in the disposable test directory passed in Chrome. It opened the approval, manual reminder and unknown outcome from Today. It checked profile selection, draft loading, saving, tag filtering, unfinished writing, keyboard access to settings, owner and member access, and a draft request failure. Dropping a successful scheduling response locked the editor. Resending used the same body and key and produced one publication, which was then cancelled.
- The same check measured horizontal overflow on Today, Schedule, publications, the composer and both settings screens at 320, 375, 390, 570, 600, 768, 816, 960, 1200 and 1440 pixels. All fit.
- `LIVE=1 node capture.mjs` signed in through the private HTTPS address. `node gallery.mjs` verified the twelve images of Today, Schedule and the composer in both appearances at 1200 × 1100 and 390 × 844. With three cards, the first card began at 249 px on desktop and 231 px on phone in both the demo and Web. The first desktop schedule row began at 679 px in both.

## Limits

The browser scripts and screenshots are local to the preview host. The unit tests are in Web. Repeat the browser check with two organizations, a named profile, three drafts, one approval, a due reminder, an unknown outcome and a scheduled publication. No browser testing dependency was added. Add a maintained browser suite if more flows depend on navigation between these screens.

Phone sizes were emulated. Physical devices, screen readers, other browser engines, very large lists and real provider delivery were not tested. Covers are typography and decorative artwork. Nothing is attached to a post. The static artwork moved under Web's public directory. External consumers of the previous paths could not be checked.
