# 0020. Retrieval (RAG): a local index in Node's SQLite, hybrid search, answers that must cite

Date: 2026-12-12. Status: accepted (13 Dec 2026), as built in Phase 10, Sprints R1 to R4. The embedding
model, left open until the laptop's R0 spike, is `all-minilm` at 800 characters (13 Dec 2026, tables in
`docs/STATUS.md`); changing it is one setting and a re-index.

## Context

The agents, the CLI and the MCP server answer from what a model already knows plus what a tool call
returns. They cannot read the repository's own knowledge: 19 ADRs, 13 learning guides, the
troubleshooting and CI lessons, the domain records in `memories/repo/domain`, the specs and page
objects, and past triage and healing decisions (about 215 Markdown and JSONL files). The Triage
agent finds a past case only by its exact error signature.

Retrieval-augmented generation (RAG) closes that gap: split the knowledge into chunks, index them,
find the chunks that match a question, and give only those to the model with an instruction to cite
them. Three earlier decisions bound the design:

- ADR 0004: AI is off unless `AI_ENABLED=true`, it runs locally by default, and every AI path has a
  non-AI fallback.
- ADR 0006: no native build steps; stores sit behind an interface with more than one implementation.
- ADR 0014: rules first, a tool budget, CI never calls a hosted model, live-model evals run on the
  laptop.

The laptop (Dell Latitude 7420, i7-1185G7, 32 GB, no dedicated GPU) is the only place a model runs.

## Decision

- **One package, `@aiqa/rag-engine`.** Sources, chunkers, an `EmbeddingProvider` interface (Ollama's
  `/api/embed` and a deterministic fake), a `VectorStore` interface, retrieval, a context builder and
  `ask()`. The rest of the repository gains small, optional call sites: `aiqa rag …`, one read-only
  MCP tool (`knowledge_search`), a `retrieve` tool for four agents, and a web panel.
- **Embeddings from Ollama on the laptop.** The default model is `all-minilm` (Apache-2.0, 384
  dimensions) with chunks of up to 800 characters. On the laptop's CPU it found the right file for all
  14 R0 questions, as `nomic-embed-text` (768 dimensions) did, but indexed in 70 s against 638 s, and
  only it meets R1's full index in under five minutes. It reads at most 256 tokens, so chunks stay at
  800 characters to keep each one whole in its vector. `qwen3-embedding:0.6b` was not measured, being
  larger and slower than `nomic-embed-text`. If the questions grow and recall drops, `nomic-embed-text`
  is the first model to try again, on a machine with a GPU. The model is a setting (`RAG_EMBED_MODEL`); the index records which model
  built it and refuses to mix vectors from two models.
- **The default store is `node:sqlite`.** A chunk table, an FTS5 full-text index for keywords, and
  embeddings as Float32 blobs scored by cosine in TypeScript. A few thousand chunks score by brute
  force in milliseconds, so no vector extension is needed. The R0 spike checks FTS5 on each machine
  (it is present in Node 22.23 on Linux). An in-memory store serves the unit tests; a pgvector store
  shows the enterprise path in the Docker stack and Kubernetes, as its own `rag-db` service so the
  data suites' Postgres and its migration tests are untouched. One contract suite runs against all
  three, as ADR 0006 does for the run history.
- **Hybrid search.** BM25 from FTS5 and vector similarity, merged by reciprocal rank fusion (k = 60).
  Exact names (locator keys, endpoints, ADR numbers, error codes) need keywords; questions phrased in
  other words need meaning. No re-ranker until the R2 evaluation shows a gap.
- **Chunking by structure.** Markdown at headings with the heading path kept on each chunk, long
  sections split at paragraphs; TypeScript by top-level symbol; JSONL one record per chunk. The
  default size comes from the R0 spike.
- **Answers must cite.** Retrieved chunks reach the model wrapped and labelled as data, never as
  instructions. An answer whose citations are not among the retrieved chunks is rejected, and a low
  top score gives "not in the docs" instead of a guess.
- **Off by default, incremental, local.** `RAG_ENABLED` defaults to false. Indexing is on demand and
  re-embeds only chunks whose content hash changed. The index lives in `.aiqa/rag/` (git-ignored).
  An allow-list names the folders that may be indexed; `.env` files, `.aiqa/`, `node_modules` and
  generated output never are.

## Alternatives considered

| Option                                     | Why not now                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| `sqlite-vec` extension                     | Native and pre-1.0 (ADR 0006); revisit past about 50,000 chunks                  |
| Qdrant, Chroma                             | One more service to run and keep green in three CI systems                       |
| LanceDB                                    | Native binaries; not needed at this size                                         |
| LangChain.js, LlamaIndex.TS                | Heavy for one pipeline; ADR 0014 already left agent frameworks out               |
| Hosted embeddings (OpenAI, Voyage, Cohere) | Cost, and the repository's text would leave the laptop                           |
| Vector-only search                         | Misses identifiers and code names, which testers search for most                 |
| Ragas, DeepEval for evaluation             | Python, a second toolchain; the repo's own eval runner and judge do the same job |

## Consequences

- Asking the repository works offline, on the laptop, with nothing to pay for. CI checks the
  pipeline without a model (a fake embedder, keyword-only recall as a gate); live recall and answer
  quality are measured nightly on the laptop, as the agent evals are.
- A first full index costs CPU minutes once; after that only changed chunks are embedded.
- Changing the embedding model means re-indexing everything; the index says so instead of mixing.
- Retrieval only helps an agent if its evals improve; Phase 10 R3 keeps the tool off for any agent
  it does not help.
- People ask the same index from the web app ("Ask the docs" on the chat page): read-only, citations
  linked to their sources, and the sources alone with the reason when no model is available.

How it was built and is tested: [`docs/architecture/rag.md`](../architecture/rag.md).
