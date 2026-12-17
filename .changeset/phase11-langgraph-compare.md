---
'@aiqa/ai-agents': minor
'@aiqa/langgraph-compare': minor
---

Sprint A6's runtime comparison. `@aiqa/langgraph-compare` (new, private) builds the failure-to-bug
workflow on LangGraph.js and `pnpm agents:compare` scores it against our own runtime with the same
twelve tasks; ADR 0021 records the result (same scores; our runtime kept). `@aiqa/ai-agents` now
exports Triage's prompt, tools and next steps (`triagePrompt`, `triageTools`, `TRIAGE_NEXT_STEP`) so
another runtime can ask the model exactly what Triage asks.
