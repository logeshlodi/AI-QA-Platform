---
'@aiqa/ai-agents': minor
---

Workflow runs (Phase 11, Sprint A1): `runWorkflow` runs a plan of typed steps one at a time and
saves the run's state to `.aiqa/runs/<id>/state.json` after every step; `resumeWorkflow(id)` carries
on after a crash from the last finished step. A failed step is re-planned (twice at most, by default),
keeping the finished steps; a step marked `risky` runs only when the approver agrees, and is shown the
step, its reason and what the run has found so far.
