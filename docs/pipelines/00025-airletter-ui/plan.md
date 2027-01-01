# Plan 00025 — Airletter for the existing web UI

## Standing

Built and verified locally. Awaiting operator review of the result and proposed decisions D3 and D4. The intent remains `in-progress`.

## Changes

- Applied the supplied static wordmark and favicons, shared light/dark colors, typography, controls, lists, notices and status treatments. System appearance still selects the theme.
- Added a keyboard skip link, active navigation, visible administration field labels, one page heading and same-page organization links. Publishing comes before administration. The no-channel guidance now points to Channels rather than saying it is above the form.
- Moved the six static SVGs unchanged into Web's public directory, updated DESIGN.md and copied public assets into the standalone Web image.
- Kept existing request handlers, routes, permissions and publishing logic. Added no application dependency or new product capability.

## Verified

- Read DESIGN.md and the current Web components. Listed the binding decisions with the command in the pipeline README and read them. No decision needs to be overturned for the visual refactor.
- The worktree was clean on main after #115 merged. Its reviewed documentation is incorporated into main. Created feat/airletter-ui from current origin/main.
- `pnpm --filter @postwhere/web typecheck`: passed.
- `pnpm --filter @postwhere/web test`: all 123 tests passed, with none skipped.
- `pnpm --filter @postwhere/web build`: passed. `docker build -f apps/web/Dockerfile -t postwhere-airletter-ui-web:review .` also passed with the final Web files. Browser checks used that production image, with its public asset directory, rather than the development server.
- `pnpm exec oxfmt --check DESIGN.md apps/web/app docs/pipelines/00025-airletter-ui` and `git diff --check`: passed.
- Ran 38 browser checks in Chrome 159.0.8154.113 through Playwright 1.66.1. All passed against the final image with fresh disposable Auth/API data. The scripts were `checks.mjs` (27), `admin-checks.mjs` (9) and `long-layout.mjs` (2) under `/tmp/postwhere-airletter-ui`. That directory also holds their JSON results, logs and screenshots.

The browser checks covered:

- The six deployed SVGs return HTTP 200 with SVG content types and hashes identical to the original artwork. The wordmark follows light/dark changes. Both favicon variants are in the page metadata.
- Organization layouts fit 320, 375, 768, 1024 and 1440 pixel widths in both appearances. Desktop and phone screenshots also cover organizations, My view, sign-in, activity, administration, invitations, empty lists, errors, loading and an unconfirmed submission.
- Keyboard entry through the skip link and section links reaches the intended focus target. Each complete page has one main heading, and the main navigation identifies the current view.
- Profile choice, draft save/open with tags, unfinished writing through refresh, future scheduling, changes and cancellation work. An agent's post remains awaiting approval until a human approves it. Failed work can be scheduled again. An unknown outcome has no blind retry and requires an explicit report.
- Manual reminders become reported records, and the separate record form works on a phone. A deliberately lost create response keeps the submitted fields locked. Sending it again uses the same body and idempotency key, leaving one publication.
- Profiles, key creation/exchange/revocation, role changes, invitations, sign-up, invitation acceptance and organization rename work. A member sees only joined organizations and has no connection or key management controls. A direct URL does not reveal another organization's content.
- Connection refusals and callback recovery remain readable without contacting a real provider. Loading and API failures preserve the shell. No page errors occurred.
- The sample name `AnExtremelyLongOrganizationNameWithNoSpacesForLayoutTesting` initially widened a 320 pixel page to 717 pixels. Inherited main-content wrapping fixes both the organization heading and organization list. Both now stay at 320 pixels, also with `avery.with.a.very.long.example.address@example.invalid` in the header.

## Deliberate limits

No component test framework or browser dependency was added to Web for this presentation change. The existing tests cover the unchanged publishing helpers; the disposable browser checks cover the rendered UI and real local requests. If the interaction surface grows, add a maintained browser smoke suite rather than tests that merely repeat CSS declarations.

Screen readers, Safari, Firefox, physical phones and lists containing thousands of posts were not tested. Phone checks used Chrome viewport emulation. Real provider authorization and delivery were not exercised: all accounts, credentials and links were synthetic, and native publications were scheduled in the future. The API, Auth and Worker implementations were not changed.

The static artwork's repository paths change under D4. All references found in this repository were updated; external links to the old paths cannot be checked here. Shared build caches and unrelated worktrees, containers and data are outside this task.
