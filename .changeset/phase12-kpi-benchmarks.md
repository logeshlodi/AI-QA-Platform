---
'@aiqa/reporting-engine': minor
'@aiqa/web': minor
---

Benchmark figures for the KPI page: `healingSuccess` (share of heal attempts that healed),
`triageTime` (mean triage time, by model and by rules) and `flakyReduction` (flaky tests per run
before and after the quarantine began, from `quarantineStart`). The web app's KPI page shows them as
three tiles, each saying "Not measured yet" and why until there is something to measure.
