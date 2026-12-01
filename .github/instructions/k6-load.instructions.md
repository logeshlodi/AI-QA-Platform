---
applyTo: packages/load-tests/**/*.{ts,js}
description: Rules for k6 load and performance scripts
---
<!-- Generated from ai-kit/instructions/k6-load.instructions.md by pnpm ai-kit:sync. Edit the source, not this file. -->

# k6 load scripts

## Mandatory

- Target only our own services (`apps/order-service`, `apps/web`) through the configured base URL.
- Every script declares `thresholds` (p95 latency, error rate) so a run passes or fails on its own.
- Name the scenario's shape (smoke, load, stress, spike, soak) and its arrival rate or VUs in options.
- Use `check()` for each response and tag requests by endpoint so results group by operation.
- Test data comes from a generator or SharedArray, not from the response of a previous iteration's
  shared state.

## Forbidden

- Any public demo site, third-party API or production URL as a target.
- Unbounded loops or `sleep(0)` hammering; scenarios without a duration or iteration cap.
- Credentials in the script; reading `.env` directly.

## Error-message template

`<script> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`
