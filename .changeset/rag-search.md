---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
'@aiqa/mcp-server': minor
'@aiqa/shared': minor
---

RAG search and answers (Phase 10, Sprint R2): `pnpm aiqa rag search` runs keyword and vector search merged by reciprocal rank fusion, and falls back to keywords with a reason. `pnpm aiqa rag ask` has the local model answer from numbered sources and checks every citation; an answer that cites nothing, or a source it was not given, is replaced by the sources. `pnpm rag:eval` scores a 40-question golden set by recall@5 and MRR, and CI runs it on keywords alone with a 0.75 floor. The MCP server gains a `knowledge_search` tool over the same index. A low best-match similarity (`RAG_MIN_SIMILARITY`, default 0.3) gives "not in the docs" without asking the model. `pnpm rag:eval --answers --judge --record` scores the answers themselves (answered with valid citations, cited the right file, faithfulness by the judge, declined on 8 questions the docs do not cover) and runs nightly on the laptop.
