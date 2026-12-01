---
name: k6-load-design
description: 'Design a k6 load test for our own services: the question it answers, scenario shape, arrival rate, thresholds, data and how to read the result.'
---

# k6 load test design

A load test answers one question with numbers. Write the question first.

## Steps

1. Question: e.g. "p95 of POST /orders stays under 300 ms at 50 requests/s".
2. Shape: smoke (1 VU, 1 min), load (expected rate), stress (step up to failure), spike (sudden x10),
   soak (expected rate for an hour).
3. Executor: `constant-arrival-rate` for rates, `ramping-vus` for users; set duration and max VUs.
4. Thresholds: `http_req_duration{p(95)}`, `http_req_failed` rate, plus checks rate.
5. Data: generated per iteration; no shared mutable state.
6. Target: `apps/order-service` via the configured base URL only. Run with `pnpm perf:load`.
7. Read the result: thresholds, then the latency distribution and errors by tag; compare with the
   last run in the reports.
