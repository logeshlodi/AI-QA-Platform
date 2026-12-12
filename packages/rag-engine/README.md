# @aiqa/rag-engine

Retrieval over the repository's own knowledge, so the agents and people can find the right ADR,
guide, page object or past failure by meaning, not only by exact words. Phase 10; the design is
[ADR 0020](../../docs/adr/0020-rag-local-hybrid-search.md). Everything runs locally: no hosted model,
no network beyond Ollama on `localhost` (ADR 0004, ADR 0014).

## Sprint R1: ingest and index

- **Sources** (`src/sources/`): an allow-list of folders (`files.ts`: ADRs, learning guides, docs,
  ai-kit, READMEs, domain memories, page objects, components, flows, screens, fixtures and specs),
  plus records (`records.ts`): one per interview question, one per distinct past failure from the run
  history, one per review decision. Secrets, dependencies and generated output are never read,
  whatever a source says. Run errors and people's notes are marked `untrusted`.
- **Chunkers** (`src/chunk/`): Markdown at H1 to H3 with the heading path kept and code fences
  respected, TypeScript by symbol with the compiler's own parser (a large class splits by member, a
  test by its title), JSONL one record per chunk. Default size 1,500 characters (`RAG_CHUNK_SIZE`).
- **Embedders** (`src/embed/`): Ollama's `/api/embed` (default `nomic-embed-text`, `RAG_EMBED_MODEL`),
  a deterministic `FakeEmbedder` for tests and trials, and `NoEmbedder` for a keyword-only index.
- **Stores** (`src/store/`): one `VectorStore` interface (ADR 0006). SQLite on Node's built-in driver
  (FTS5 for BM25, vectors as Float32 blobs, cosine in memory) is the default at `.aiqa/rag/index.db`;
  an in-memory store backs the unit tests. Both pass the same contract tests. pgvector comes in R4.
- **Indexer** (`src/indexer.ts`): incremental twice over. An unchanged document is skipped; in a
  changed one, a chunk whose hash is already stored keeps its vector. A new chunk size re-chunks
  everything but still reuses vectors. Two embedding models are never mixed in one index.

## Use it

```bash
pnpm aiqa rag index            # build or refresh (auto: Ollama when AI_ENABLED=true, else keyword-only)
pnpm aiqa rag index --rebuild  # start again, e.g. after changing RAG_EMBED_MODEL
pnpm aiqa rag status           # what is in the index and what changed since
```

For vectors: `AI_ENABLED=true`, Ollama running, and `ollama pull nomic-embed-text` once. Without
them the index is keyword-only, and adding vectors later needs no `--rebuild`.

Search, `rag ask` with citations and the golden-set eval come in R2.
