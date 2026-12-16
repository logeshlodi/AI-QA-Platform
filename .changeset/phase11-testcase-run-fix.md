---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Test case to automation, run and fix: `aiqa automate --generate --run` runs the checked spec in
Chromium with a trace. Triage sends a script problem back to the generator with the run's error and
trace (three runs in all, then it stops and says why), runs a timing problem again, stops on a broken
site, and hands a product failure to the bug agent without changing the spec. `runAndFix` and
`formatRunFix` are exported from `@aiqa/ai-agents`, and `generateSpec` takes a `start` spec to correct.
