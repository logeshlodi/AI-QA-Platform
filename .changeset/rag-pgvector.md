---
'@aiqa/rag-engine': minor
'@aiqa/shared': minor
'@aiqa/cli': minor
'@aiqa/data-framework': minor
---

pgvector store for the knowledge index (Phase 10 R4). `RAG_STORE=pgvector` with `RAG_DATABASE_URL`
keeps the index in Postgres with pgvector; it passes the same store contract as SQLite and memory,
now shared as `storeContract()`. `aiqa rag eval --store pgvector` scores the golden set on it. The
Docker stack and the Kubernetes chart gain `rag-db`, and the data suite runs the contract there.
