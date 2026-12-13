---
'@aiqa/ai-agents': minor
---

Supervisor with sub-agents (Phase 11, Sprint A1): `supervise()` hands parts of a task to sub-agents
through the hand-off contracts, checking each input and output at the boundary, inside one shared
budget of hand-offs and tokens. Refusals and failures come back as results the supervisor can act on.
