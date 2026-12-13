---
'@aiqa/ai-agents': minor
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
'@aiqa/mcp-server': minor
'@aiqa/shared': minor
---

Agents search the knowledge index (Phase 10 R3). Triage, the Generator, the Planner and Healing review
gain a `retrieve` tool within their tool budgets, off unless `RAG_ENABLED=true` and the index exists;
`RAG_AGENTS` picks which agents get it. `aiqa agents eval all --ab` runs them with and without the
tool, records both halves and suggests `RAG_AGENTS`. The MCP server's `knowledge_search` now follows
`RAG_ENABLED` too.
