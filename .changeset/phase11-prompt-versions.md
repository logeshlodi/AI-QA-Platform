---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Every system prompt an agent sends now has a version (Phase 11, Sprint A0). A prompt text changed
without a version bump fails the unit tests, the lock file keeps the hash of every version accepted,
and each model run in `.aiqa/agents/runs.jsonl` records the prompt it sent, such as `triage@1` or
`triage@1+retrieve@1`. `aiqa agents log` shows it in a new Prompt column.
