---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Add the Bug agent (Phase 11, Sprint A2): a failure Triage calls product becomes a Markdown bug report
with a severity, steps, expected and actual results, and the run's evidence. Any other verdict is
refused. `aiqa agents bug` writes one report per product failure of a run to `.aiqa/bugs`.
