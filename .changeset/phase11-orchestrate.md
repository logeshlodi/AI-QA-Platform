---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Add `aiqa orchestrate --story <file>` (Phase 11, Sprint A3): one story from requirement to release
note in a single workflow run of nine steps (requirement, plan, generate, execute, triage, bug, heal,
report, release). Each step is saved and logged in `.aiqa/runs/<id>/` with its Markdown, a person
agrees before specs are written or browsers start, and the release gates are decided by rules. The
story parser no longer runs a "so that" with no full stop into the first scenario.
