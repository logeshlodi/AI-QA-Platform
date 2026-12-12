---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
'@aiqa/shared': minor
---

New `@aiqa/rag-engine` package (Phase 10, Sprint R1): it indexes the repository's docs, ADRs, guides, test code, interview bank, past failures and review decisions into a local SQLite index, with embeddings from Ollama when AI is on and keyword search otherwise. `pnpm aiqa rag index` builds or refreshes it (only changed chunks are embedded again) and `pnpm aiqa rag status` says what is out of date. New settings: `RAG_ENABLED`, `RAG_EMBED_MODEL`, `RAG_STORE`, `RAG_TOP_K`, `RAG_CHUNK_SIZE`.
