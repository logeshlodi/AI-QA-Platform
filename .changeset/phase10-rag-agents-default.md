---
'@aiqa/shared': minor
---

`RAG_AGENTS` now defaults to `planner,healing-review`, the laptop A/B's verdict (Phase 10 R3): with
the retrieve tool no agent scored lower, but Triage and the Generator gained nothing, so they run
without it unless `RAG_AGENTS` names them (or is `all`).
