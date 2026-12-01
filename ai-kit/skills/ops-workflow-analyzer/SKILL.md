---
name: ops-workflow-analyzer
description: Analyse an operational workflow (CI pipelines, release, environment set-up, nightly runs) for slow, manual, fragile or unowned steps, and propose fixes with their payoff.
---

# Ops workflow analyzer

Make the work that keeps tests running faster and less fragile.

## Steps

1. List the steps (pipeline stages or runbook steps) with their duration and failure rate from history
   (GitHub Actions, Jenkins, Azure DevOps runs, `docs/ci-lessons.md`).
2. Mark each: manual, slow (top 20 % of time), fragile (fails without code changes), unowned.
3. For each marked step propose a fix: cache, parallelise, skip when unaffected, automate, add a
   health check, assign an owner. Estimate the saving.
4. Rank by saving ÷ effort and list the first three to do.
