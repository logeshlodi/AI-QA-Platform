---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Test case to automation, measured: `aiqa agents eval automate` takes 20 labelled manual test cases
(SauceDemo, TodoMVC and Restful-Booker; plain steps, Gherkin, TestRail CSV and Xray JSON) through the
whole pipeline and records the first-time pass rate, success within three runs, the review score, and
minutes and tokens per case. Its gate is 15 of the 20 ready to approve with no hand edits, and the
spec judge counts only after it passes its calibration on a good and a poor spec. `--budget` stops
new cases after a number of minutes. `AUTOMATE_EVAL_CASES`, `summariseAutomateEval`,
`formatAutomateEval`, `calibrateSpecJudge` and `TokenCountingLog` are exported from `@aiqa/ai-agents`.
The Jenkins agents nightly runs it in a new stage (parameter `RUN_AUTOMATE`).
