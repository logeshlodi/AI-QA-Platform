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
  test by its title), JSONL one record per chunk. Default size 800 characters (`RAG_CHUNK_SIZE`).
- **Embedders** (`src/embed/`): Ollama's `/api/embed` (default `all-minilm`, `RAG_EMBED_MODEL`),
  a deterministic `FakeEmbedder` for tests and trials, and `NoEmbedder` for a keyword-only index.
- **Stores** (`src/store/`): one `VectorStore` interface (ADR 0006). SQLite on Node's built-in driver
  (FTS5 for BM25, vectors as Float32 blobs, cosine in memory) is the default at `.aiqa/rag/index.db`;
  an in-memory store backs the unit tests. pgvector joined them in R4 (below); all three pass the same
  contract tests.
- **Indexer** (`src/indexer.ts`): incremental twice over. An unchanged document is skipped; in a
  changed one, a chunk whose hash is already stored keeps its vector. A new chunk size re-chunks
  everything but still reuses vectors. Two embedding models are never mixed in one index.

## Sprint R2: search, ask and the retrieval eval

- **Search** (`src/search.ts`): BM25 and cosine, 20 candidates each, merged by reciprocal rank fusion
  (k = 60). When the index has no vectors, or its model differs from the one available, it falls back
  to keywords and says why.
- **Context and prompt** (`src/context.ts`): each hit becomes a numbered source between markers with
  its file, line and trust label. Marker text inside a chunk is escaped, so a chunk cannot close its
  own source and pose as an instruction. A hit that does not fit the context budget is left out whole.
- **Ask** (`src/ask.ts`): the local model (ai-engine's `LlmProvider`) answers from the sources and
  cites them as `[n]`. Every citation is checked. An answer that cites a source it was not given, or
  cites nothing, is not shown; the person gets the sources instead. With AI off, `rag ask` gives the
  sources and no answer (ADR 0004). In hybrid mode, when the best passage is less similar than
  `RAG_MIN_SIMILARITY` (default 0.3), it says "not in the docs" with that reason and never asks the
  model, so a weak match cannot turn into a confident guess.
- **Eval** (`src/eval.ts`, `eval/golden.jsonl`): 40 questions with the files that answer them, by kind
  (exact names, meaning, code, records), scored by recall@5 and MRR, and by context precision (the
  share of the top five that are expected files) and context recall (the share of expected files
  found). CI runs it on keywords alone with a floor of 0.75 (0.80 on 24 December); the R2 gate with the
  model is 0.80.
- **Answer eval** (`src/answer-eval.ts`, `eval/not-in-docs.jsonl`): `rag eval --answers` asks the
  model every golden question and 8 questions the docs do not cover. It reports the share answered
  with valid citations, the share of those that cite an expected file, the share of unanswerable
  questions declined, and with `--judge` a faithfulness score from the ai-agents judge (1 to 5) and
  an answer relevance score (the judge's "answers the question" criterion, 1 to 5). It
  also prints the median best-match similarity of each group, to set `RAG_MIN_SIMILARITY` by data.
  `--record` saves the scores to the run history as suite "rag". `--max-questions N` asks at most N,
  spread evenly over both sets (at least one the docs do not cover), and `--budget M` stops asking
  new questions after M minutes, records what was measured and says how many were left. It needs
  the model, so it runs in the Jenkins nightly (`Jenkinsfile.agents-nightly`, stage "RAG evals": 12
  questions on weeknights, all of them on the Sunday full run), not in GitHub's CI.
- **Gate** (`src/gate.ts`, Phase 11 A5): `rag eval --gate` compares tonight's run with the last
  passing run recorded in the same setup and fails if any measure dropped: retrieval (recall@5, MRR,
  context precision, context recall) beyond rounding, answers (answered, cited, declined) by more
  than 0.1, and the judge's faithfulness and relevance by more than half a point. Answers are only
  compared with a run that asked the same questions and asked all of them. A failed run is recorded
  as failed, so it never becomes the baseline; a run with `--record` and without `--gate` sets a new
  baseline on purpose. The Jenkins nightly runs with `--gate`.
- **MCP**: the platform's MCP server has a `knowledge_search` tool over the same index.

## Sprint R3: the agents search the index

- **Retriever** (`src/retriever.ts`): `knowledgeRetriever()` turns the laptop's index into a plain
  search that gives passages (path, heading, line, source, trust, text, score). It is off unless
  `RAG_ENABLED=true` and the index exists, and opens the store for each search, so a long-running
  caller never holds the file while `rag index` rebuilds it. `storeRetriever()` does the same over a
  store that stays open.
- **Agents**: ai-agents' `retrieve` tool uses it in Triage, the Generator, the Planner and Healing
  review, within each agent's tool budget. `RAG_AGENTS` (default `planner,healing-review`; or `all`, `none` or a comma list)
  says which agents get it. See the ai-agents README.
- **A/B**: `aiqa agents eval all --ab` runs those agents with and without it and records both
  halves; the Jenkins job does this after `rag index` on its Sunday full run (parameters `RUN_RAG_AB`
  and `FULL_RUN`).
- **MCP**: `knowledge_search` now follows the same switch: off unless `RAG_ENABLED=true`.

## Sprint R4: pgvector

- **pgvector store** (`src/store/pgvector.ts`): the same `VectorStore` on Postgres with the pgvector
  extension, for a team that wants one shared index instead of a file per laptop. `RAG_STORE=pgvector`
  and `RAG_DATABASE_URL` switch to it. Keyword search is BM25 in SQL over a column of the same stemmed
  terms the other stores use, so a question finds the same passages whichever store holds them
  (recall@5 0.85 on keywords alone, as SQLite). Vectors use the `<=>` cosine operator. Each store can
  live in its own schema, so tests and evals never touch a real index.
- **Contract** (`src/store/contract.ts`): nine checks every store must pass, run by the unit tests on
  memory and SQLite, and on pgvector when `RAG_TEST_DATABASE_URL` is set. The data suite runs them
  against the stack's `rag-db` (Docker and the Kubernetes chart), so `pnpm stack:test` covers it.
- **Eval on pgvector**: `pnpm rag:eval --rewrite model    # the golden set with the model's wordings (AI_ENABLED=true)
pnpm rag:eval --store pgvector` scores the golden set on a pgvector index in
  its own schema and drops it afterwards.

## Sprint R4: "Ask the docs" in the web app

- **Panel** (`apps/web/src/app/chat/DocsPanel.tsx`): on the chat page, one question at a time, for
  any signed-in viewer. Each `[n]` links to its source in the list below the answer; untrusted
  sources are marked, and a toggle leaves them out. It shows four states: an answer, the sources
  without an answer (no model, or an answer whose citations failed), not in the docs, and not
  available here (with the reason: `RAG_ENABLED` off, no index yet, or pgvector without a URL).
- **Route** (`apps/web/src/app/api/docs/route.ts`, `src/lib/docs.ts`): read-only, logged to the chat
  log as agent `docs`. The app reads `AIQA_RAG_INDEX` (default `.aiqa/rag/index.db`) or pgvector.
- **Slim entry** (`src/serve.ts`, `@aiqa/rag-engine/serve`): ask, search and the stores without the
  chunkers, so the web app does not bundle the TypeScript compiler.
- **Tests**: `apps/web/tests/docs.test.ts` (route logic, scripted model) and the "Ask the docs"
  specs in `apps/web/tests/e2e/chat.spec.ts`, on a keyword-only index the fixture seed writes.

## Phase 11, Sprint A5: RAG depth

Every A5 option is additive: the defaults Phase 10 measured stay as they are, and an option is kept
on only where `pnpm rag:eval` shows it raises a measure.

- **Loaders** (`src/sources/loaders.ts`): PDF (pdf.js, one `## Page n` section per page, the title
  from the metadata), Word (mammoth, by the document's styles) and HTML (headings, paragraphs, lists,
  table rows and code; scripts, styles and navigation dropped) become Markdown, so the Markdown chunker
  splits them at their headings. They read the `library` source only: `docs/library/`, which is
  git-ignored so a company document put there stays on that laptop. Its files were written outside the
  repository, so they are `untrusted`. A file over 20 MB, or one a loader cannot read (encrypted,
  broken, a scan with no text), is skipped with the reason and the rest is indexed. Chunks of a loaded
  file carry no line number: the heading (`Guide > Page 3`) says where to look.
- **Metadata filters** (`src/filter.ts`, `SearchFilter`): besides source and trust, a search can keep
  only some kinds of document (`markdown`, `typescript`, `jsonl`, `record`) and only a span of days
  (`since`, `until`, both inclusive, as YYYY-MM-DD). A file is dated by the day it last changed on
  disk, a past failure by the last run it was seen in, a decision by the day it was made; interview
  questions have no date, so a dated search leaves them out. Each chunk keeps its document's kind and
  date in the store (new `kind` and `date` columns, which SQLite and pgvector add to an older index
  themselves). The first `rag index` after the upgrade writes every document again to fill them in,
  reusing every vector, so nothing is embedded twice. `rag search` and `rag ask` take `--kind`,
  `--since` and `--until`; the MCP tool `knowledge_search` takes `kind`, `since` and `until` and gives
  each hit its date. A wrong value is refused with what it should be, never turned into an empty search.
- **Query rewriting and multi-query** (`src/rewrite.ts`, `--rewrite` on `rag search` and `rag eval`,
  off by default): the question is searched in up to three other wordings as well, and the ranked
  lists are merged by RRF, so a chunk several wordings find rises. `rules` needs no model: code names
  split into words (`runStore` → `run Store`) and a small list of testing synonyms (flaky and
  intermittent, locator and selector, e2e and end-to-end). `model` asks the local model for the
  wordings, checks its JSON, and uses the rules when the model is off or replies with anything else.
  The model's wordings are only ever searched for, never followed. Only the person's own wording sets
  the similarity `rag ask` compares with its floor. Measured on the golden set: keyword-only, rules
  give the same recall@5 (82.5 %) and MRR 0.561 against 0.56; with the fake embedder, recall@5 goes
  from 65 % to 67.5 %. Too small a change to switch it on; `model` waits for a laptop run with Ollama.
- **Domain lookups first** (`src/lookup.ts`, `rag search`, `rag eval` and the MCP server; on by itself when the search runs on keywords alone, `--lookup` with vectors, `--no-lookup` never): a question that names a kind of record (endpoints, rules, tables, jobs, topics) is looked
  up in `memories/repo/domain` before the search runs. Up to three records come first and the
  search's hits fill the rest. When the question names a service (`@aiqa/web`, "the web app"), only
  that service's records count; otherwise only records that share a word with the question. Each
  record is cited by its JSONL file and line, and its text names the code it was taken from. A
  question with no kind word is left to the search. On the golden set, keyword-only: recall@5 from
  82.5 % to 85 %, MRR from 0.56 to 0.617; with the fake embedder: 65 % to 70 %, 0.452 to 0.519. It was off until 24 December, when a second, held-out set of 36 questions showed the gain too (75 % to 77.8 %, and 83.3 % with one passage per file, which these searches also use). With vectors it has not been measured, so there it waits for `--lookup`.
- **Reranker** (`src/rerank.ts`, `--rerank model` on `rag search` and `rag eval`, off by default): a
  cross-encoder reads the question with each of the search's twenty candidates and puts them in order
  of how well each answers it, before the list is cut to topK. It runs on the CPU through
  Transformers.js (`@huggingface/transformers`, Apache-2.0); the model is `RAG_RERANK_MODEL`
  (`Xenova/bge-reranker-base`, MIT), quantized, downloaded from the Hugging Face hub to
  `.aiqa/rag/models` the first time it is used and read from there after. Nothing is loaded while the
  option is off. A reranker that fails leaves the search's own order and says why; `rag eval` stops
  instead, so a score is never the search's measured as the reranker's. Transformers.js imports
  sharp for image models, whose libvips binaries are LGPL-3.0; a stub in `stubs/sharp` stands in for
  it (a pnpm override), since the reranker reads text only. CI tests the wiring with a fake library
  and never downloads; whether it stays off is the laptop's call, from `pnpm rag:eval --rerank model`
  against the plain run.

## Use it

```bash
pnpm aiqa rag index            # build or refresh (auto: Ollama when AI_ENABLED=true, else keyword-only)
                               # PDFs, Word documents and HTML pages in docs/library/ are included
pnpm aiqa rag index --rebuild  # start again, e.g. after changing RAG_EMBED_MODEL
pnpm aiqa rag status           # what is in the index and what changed since
pnpm aiqa rag search "why is AI off by default" --source adr,docs
pnpm aiqa rag search "login timeout" --kind record --since 2026-12-01   # failures seen since a day
pnpm aiqa rag search "why is my e2e test flaky" --rewrite rules   # other wordings too, merged
pnpm aiqa rag search "which endpoints does the web app have" --lookup   # records first
pnpm aiqa rag search "how do I retry a flaky test" --rerank model   # reordered by the cross-encoder
pnpm aiqa rag ask "Will healing ever edit my page object?"
pnpm rag:eval                  # recall@5 and MRR on the golden set (--embedder none for keywords alone)
pnpm rag:eval --questions holdout --embedder none   # questions the search is never tuned on
pnpm rag:eval --store pgvector # the same on pgvector (RAG_DATABASE_URL, e.g. the stack's rag-db)
pnpm rag:eval --answers --judge --record   # plus the answers, judged, saved to the run history
RAG_ENABLED=true pnpm aiqa agents eval all --ab   # the agents with and without the retrieve tool
```

`rag ingest` and `rag query` are the roadmap's names for `rag index` and `rag ask`, and take the same
options.

For vectors: `AI_ENABLED=true`, Ollama running, and `ollama pull all-minilm` once. Without
them the index is keyword-only, and adding vectors later needs no `--rebuild`.

The web panel: `RAG_ENABLED=true pnpm web`, then "Ask the docs" at http://localhost:3200/chat.
