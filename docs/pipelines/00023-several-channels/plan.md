# Plan 00023 — Publishing to several channels at once

Built in one PR, for #104.

## Steps

1. API: share how create and retry claim an `Idempotency-Key`, without changing what they do. Done.
2. API: `POST …/publications/batch`, per D1 and D2. Done.
3. Web: the composer's rules in `publishing.ts`, per D3 and D4, with tests. Done.
4. Web: the composer. Done.
5. README and product page. Done.
6. Check each part of the outcome in a browser against `pnpm dev`.
7. The operator approves D1 to D4.
