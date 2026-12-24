# Architecture: retrieval over the repository (RAG)

How the platform answers questions from its own knowledge: the ADRs, learning guides, docs, page
objects, specs, past failures and review decisions. The design and what was rejected are in
[ADR 0020](../adr/0020-rag-local-hybrid-search.md); this page shows how the parts fit together. The
one rule under all of it is the same as for the rest of the AI layer: a model may phrase the answer,
but every claim must point at a passage the platform found, and that check is ordinary code.

## The pipeline

```mermaid
flowchart LR
  subgraph Index["Index (pnpm aiqa rag index)"]
    SRC[Sources: an allow-list of folders, plus records] --> CH[Chunkers: Markdown by heading, TypeScript by symbol, JSONL by record]
    CH --> H{Chunk hash already stored?}
    H -- yes --> KEEP[Keep its vector]
    H -- no --> EMB[Embed: Ollama, or none for keyword-only]
    KEEP & EMB --> ST[(VectorStore: SQLite, memory or pgvector)]
  end
  subgraph Ask["Ask (CLI, agents, MCP, web)"]
    Q[Question] --> BM[BM25 keywords] & VEC[Cosine on vectors]
    BM & VEC --> RRF[Merge by reciprocal rank fusion, k = 60]
    RRF --> GATE{Best match under RAG_MIN_SIMILARITY?}
    GATE -- yes --> NID[Not in the docs, with the reason]
    GATE -- no --> CTX[Numbered, trust-labelled sources, as quoted data]
    CTX --> M{A model?}
    M -- no --> SO[Sources only, and why]
    M -- yes --> ANS[Answer with n citations]
    ANS --> CHK{Every citation among the sources?}
    CHK -- yes --> OUT[Answer, linked to its sources]
    CHK -- no --> SO
  end
  ST --> BM & VEC
```

Everything in the index box runs on the laptop, on demand. Nothing in the ask box changes anything:
search and answers are read-only wherever they are used.

## The parts

| Part               | Where                                                          | What it does                                                                                                                                                                                                                                          |
| ------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sources            | `packages/rag-engine/src/sources/`                             | Reads only allow-listed folders; secrets, dependencies and generated output are never read. Run errors and people's notes are marked `untrusted`.                                                                                                     |
| Chunkers           | `packages/rag-engine/src/chunk/`                               | Markdown at H1 to H3 with the heading path kept; TypeScript by top-level symbol with the compiler's parser; JSONL one record per chunk. Default 800 characters.                                                                                       |
| Embedders          | `packages/rag-engine/src/embed/`                               | Ollama's `/api/embed` (`all-minilm` by default), a deterministic fake for tests, and `NoEmbedder` for a keyword-only index.                                                                                                                           |
| Stores             | `packages/rag-engine/src/store/`                               | One `VectorStore` interface (ADR 0006) on Node's SQLite (FTS5 and Float32 vectors), in memory, and on pgvector. One seven-check contract runs against all three.                                                                                      |
| Indexer            | `packages/rag-engine/src/indexer.ts`                           | Skips unchanged documents, keeps the vector of any chunk whose hash is stored, and refuses to mix two embedding models in one index.                                                                                                                  |
| Search             | `packages/rag-engine/src/search.ts`                            | 20 candidates from each of BM25 and cosine, merged by RRF. Falls back to keywords, and says why, when the index has no vectors or another model's.                                                                                                    |
| Context and prompt | `packages/rag-engine/src/context.ts`                           | Wraps each hit in `<<<source n>>>` markers with its path, line and trust label, escaping marker text inside a chunk so a passage cannot pose as an instruction.                                                                                       |
| Ask                | `packages/rag-engine/src/ask.ts`                               | Asks the model through ai-engine's provider, checks every `[n]`, and gives the sources instead of an answer that cites nothing or a source it was not given.                                                                                          |
| Evals              | `packages/rag-engine/src/eval.ts`, `answer-eval.ts`, `gate.ts` | Recall@5, MRR, context precision and recall on 40 golden questions; answers scored for valid citations, expected files, declined unanswerable questions and, with a judge, faithfulness and relevance; `--gate` fails a night when any measure drops. |
| Retriever          | `packages/rag-engine/src/retriever.ts`                         | A plain search for callers outside the package. Off unless `RAG_ENABLED=true` and the index exists.                                                                                                                                                   |

## Who uses it

```mermaid
flowchart TB
  IDX[(Knowledge index)]
  CLI[aiqa rag index, status, search, ask, eval] --> IDX
  AG[Agents: retrieve tool in Triage, Generator, Planner, Healing review] --> IDX
  MCP[MCP server: knowledge_search] --> IDX
  WEB[Web app: Ask the docs on the chat page] --> IDX
  NIGHT[Jenkins nightly: RAG evals and the agents A/B] --> IDX
```

- **CLI** (`packages/cli`): builds and checks the index, and is the way to try a question.
- **Agents** (`packages/ai-agents/src/retrieve.ts`): a `retrieve` tool inside each agent's tool budget,
  searching only the sources that help that agent. `RAG_AGENTS` names the agents that get it, and the
  nightly A/B decides which ones keep it.
- **MCP server**: `knowledge_search`, read-only, for any MCP client.
- **Web app** (`apps/web/src/lib/docs.ts`, `apps/web/src/app/chat/DocsPanel.tsx`): "Ask the docs", one
  question at a time, for any signed-in viewer. Each `[n]` links to its source in the list below the
  answer, and a toggle leaves untrusted sources out. The server imports only
  `@aiqa/rag-engine/serve`, a slim entry without the TypeScript chunker, so the app does not bundle
  the compiler.

## Where the index lives

| Setting              | Store    | Where                                                                                    |
| -------------------- | -------- | ---------------------------------------------------------------------------------------- |
| `RAG_STORE=sqlite`   | SQLite   | `.aiqa/rag/index.db` on the laptop (git-ignored); the web app reads `AIQA_RAG_INDEX`     |
| `RAG_STORE=pgvector` | pgvector | `RAG_DATABASE_URL`: the stack's `rag-db` (localhost:5433) or the cluster's `rag-db:5432` |
| (unit tests)         | memory   | In the test process                                                                      |

`rag-db` is a separate Postgres 17 service with the pgvector extension, beside the data suites'
Postgres, so the order service's database and its migration tests are untouched by the index. Each
pgvector store can live in its own schema, which is how the contract tests and `rag:eval --store
pgvector` stay away from a real index.

## Settings

| Variable             | Default                  | Meaning                                                                                                   |
| -------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `RAG_ENABLED`        | `false`                  | Agents, MCP and the web panel use the index only when true (ADR 0004)                                     |
| `RAG_EMBED_MODEL`    | `all-minilm`             | The Ollama embedding model; changing it needs `rag index --rebuild`                                       |
| `RAG_STORE`          | `sqlite`                 | `sqlite`, `memory` or `pgvector`                                                                          |
| `RAG_DATABASE_URL`   | none                     | Postgres for `RAG_STORE=pgvector`                                                                         |
| `RAG_TOP_K`          | `6`                      | Sources given to the model                                                                                |
| `RAG_CHUNK_SIZE`     | `800`                    | Characters per chunk                                                                                      |
| `RAG_MIN_SIMILARITY` | `0.3`                    | Below this best match (hybrid mode), "not in the docs" without asking the model                           |
| `RAG_AGENTS`         | `planner,healing-review` | Agents that get the retrieve tool: `all`, `none` or a comma list; the default is the laptop A/B's verdict |
| `RAG_SOURCES`        | none                     | Tracker knowledge in the index: a comma list of `jira`, `confluence`, `wiki` (see below)                  |

### Tracker knowledge: Jira, Confluence and the GitHub Wiki (Phase 12)

`pnpm aiqa rag sync [jira] [confluence] [wiki]` fetches them into `.aiqa/knowledge/<source>/`
(git-ignored), with reads only and only from the hosts in `.env`; `rag index` then reads that folder
for the sources `RAG_SOURCES` names. Nothing else changes, so with `RAG_SOURCES` empty (the default)
the index and its evaluation are the same as before.

| Source       | Setting                                 | Kept as                                  | A later sync fetches                              |
| ------------ | --------------------------------------- | ---------------------------------------- | ------------------------------------------------- |
| `jira`       | `RAG_JIRA_JQL`, and the `JIRA_*` site   | One file per issue: summary, facts, text | Issues updated since the day before the last      |
| `confluence` | `RAG_CONFLUENCE_SPACES` (the Jira site) | One file per page, storage format        | The page list, then only pages with a new version |
| `wiki`       | `RAG_WIKI_URL`, or origin's `.wiki.git` | A shallow clone of the wiki              | The newest commit                                 |

Every one is `untrusted`: other people wrote it, so it is quoted to a model as data and left out by
`--trusted-only`. Confluence pages are turned into Markdown with the HTML loader, so they split on
their headings like any guide. `--full` fetches everything again and drops issues and pages that are
gone; Confluence drops a deleted page on every sync, since the page list is complete each time.

## How it is tested

| What                                    | How                                                                                     | Where it runs              |
| --------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------- |
| Chunkers, sources, indexer, search, ask | Vitest, with the fake embedder and a fake model                                         | CI (`ci.yml#quality`)      |
| Prompt injection                        | Planted instructions in chunks; the markers are escaped and the answer is still checked | CI                         |
| Store contract                          | Seven checks on memory and SQLite; on pgvector against `rag-db`                         | CI, `pnpm stack:test`, k8s |
| Retrieval quality                       | Recall@5, keywords alone: golden and held-out sets, floor 0.75 each                     | CI                         |
| Retrieval and answers with the model    | `rag:eval`, `rag eval --answers --judge --record`                                       | Laptop, Jenkins nightly    |
| Agents with and without retrieval       | `aiqa agents eval all --ab --record`                                                    | Laptop, Jenkins nightly    |
| The web panel                           | Unit tests of the route logic; Playwright on a seeded keyword index with the stub model | CI (`ci.yml#web`)          |
| Mutation                                | Stryker on search, context, ask and the evals                                           | `mutation.yml`             |

The guide for people learning this is [RAG for testers](../learning/14-rag-for-testers.md).
