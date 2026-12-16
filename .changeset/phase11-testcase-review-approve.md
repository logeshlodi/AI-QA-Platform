---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Test case to automation, review and approval: after `aiqa automate --generate`, the spec is reviewed
and scored on coverage, locators, readability and independence (by the rules with AI off, by the
judge with a model), and an evidence pack is written beside the test case. `aiqa automate-approve <id>`
writes the approved spec as a patch and commits it alone on a new local `automate/<id>` branch.
`reviewGeneratedSpec`, `rulesScores`, `formatEvidencePack`, `approvalVerdict` and `newFileDiff` are
exported from `@aiqa/ai-agents`.
