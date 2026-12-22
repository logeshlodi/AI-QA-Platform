# AI 2: RAG, vector stores and agents

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Language models, prompts and embeddings](01-models-prompts-embeddings.md)
- **Learning objectives:** by the end you can
  - explain how [retrieval-augmented generation](../../glossary.md#rag) works: chunk, index, search, answer with citations;
  - say what a vector store does, and why this [repository](../../glossary.md#repository) has three behind one [interface](../../glossary.md#interface);
  - explain agents: tool calling, budgets, approval for writes, planning, and the [MCP](../../glossary.md#mcp) server.

## Concept: retrieval-augmented generation

### What it is

**Retrieval-augmented generation** (RAG) answers a question in two steps. First it **retrieves** the
passages most likely to hold the answer from an index of your own documents. Then it gives only those
passages to a model and asks for an answer that **cites** them. Building the index means splitting
documents into **chunks** and storing each chunk's text (and, optionally, its embedding).

### Why we need it

A model knows public text, not your repository's decisions, specs or past failures. RAG lets it answer
from those, and citations let a person check every claim against the source.

### Simple explanation

```text
index:   docs, ADRs, specs, page objects, past decisions
           → chunks (by heading in Markdown, by declaration in TypeScript)
           → BM25 keyword index  (+ embeddings, when a model is available)
search:  question → BM25 ranking + vector ranking → merged by reciprocal rank fusion → top passages
answer:  model gets the passages as quoted data → answer with [1], [2] citations → citations checked
```

```bash
pnpm aiqa rag index                       # build or refresh the index
pnpm aiqa rag search "why no Testcontainers"   # passages only, no model
pnpm aiqa rag ask "why no Testcontainers"      # an answer that must cite (AI_ENABLED=true)
pnpm rag:eval --embedder none --min-recall 0.75 # retrieval measured on 40 labelled questions
```

### Analogy

An open-book exam: find the right pages first, then write the answer, with page numbers, so the
examiner can check it.

### Diagram

```mermaid
flowchart LR
  Q[question] --> K["BM25: exact words"]
  Q --> V["vectors: meaning"]
  K --> R["reciprocal rank fusion"]
  V --> R
  R --> P["top passages, labelled trusted or untrusted"]
  P --> M["model: answer with citations"]
  M --> C{"every citation points at a passage?"}
  C -- yes --> A[answer]
  C -- no --> X[rejected]
```

### Real-world example

A team's chatbot answered questions about their [test framework](../../glossary.md#test-framework) from the model's memory. It described a
retry setting the framework did not have. With retrieval and citations, the answer quoted the real
config file and the invented setting disappeared.

### Enterprise and production example

Companies index wikis, tickets and code, combine keyword and vector search, measure retrieval recall on
a labelled question set in [CI](../../glossary.md#ci), and show citations with every answer.

### In this repository

- `packages/rag-engine`: chunkers for Markdown, [TypeScript](../../glossary.md#typescript) and documents (`src/chunk/`), sources for
  files and knowledge records (`src/sources/`), and `search.ts`, whose comment explains the hybrid
  search: [BM25](../../glossary.md#bm25) wins on exact names, vectors on meaning, merged by reciprocal rank fusion (RRF).
- `rewrite.ts` (other wordings of the question) and `rerank.ts` (a cross-encoder reorders the top few)
  are off by default; each stays on only where `rag:eval` shows a gain.
- [ADR](../../glossary.md#adr) 0020 records the design. CI runs `rag:eval` keyword-only with a recall floor of 0.75 on 40
  labelled questions (`packages/rag-engine/eval/golden.jsonl`).
- Each chunk is labelled `trusted` or `untrusted`, and both reach a model as quoted data, never as
  instructions (ADR 0014).

### When to use it and when not to

- RAG when answers must come from your own documents and be checkable.
- Keyword-only retrieval when no embedding model is available; it still works.
- Not for questions a database query answers exactly.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                                 |
| --------------------------------------------- | ------------------------------------------------------------- |
| Answers from your own sources, with citations | Only as good as retrieval; a missed passage is a wrong answer |
| Recall can be measured and gated in CI        | The index must be kept fresh                                  |

### Common mistakes

1. No labelled questions, so a change that breaks retrieval goes unnoticed.
2. Chunks too big (the answer is buried) or too small (no context).
3. Retrieved text treated as instructions.

### Best practices

- Measure recall before and after every change to chunking, sources or search.
- Require citations and check them.

### Production recommendations

Gate retrieval recall in CI, re-index on change, label sources by trust, and keep a keyword-only path
for when the embedding model is down.

### Told three ways

- **To a junior engineer:** find the right passages, then answer from them with citations.
- **To a senior engineer:** heading- and declaration-aware chunks, BM25 plus vectors with RRF, optional
  rewrite and rerank kept only when measured, recall gated in CI.
- **In an interview:** "Our RAG engine chunks Markdown by heading and TypeScript by declaration. It
  searches with BM25 and vectors merged by reciprocal rank fusion. Answers must cite passages, and CI
  gates keyword-only recall at 0.75 on 40 labelled questions."

### Questions

- **Interview:** Why hybrid search instead of vectors only?
  <details><summary>Answer</summary>Keywords win on exact names and codes, vectors on meaning; together they miss less.</details>
- **Coding:** Measure retrieval without a model.
  <details><summary>Answer</summary>`pnpm rag:eval --embedder none --min-recall 0.75`</details>
- **Scenario:** A new document drops recall below the floor. What do you check?
  <details><summary>Answer</summary>Which golden questions it displaced, and whether it truly answers them or only shares words.</details>

## Concept: vector stores

### What it is

A **vector store** (vector database) keeps chunks with their embeddings and finds the nearest vectors to a
query vector quickly. Examples are pgvector (an extension to Postgres), dedicated vector databases, or a
simple table in SQLite for a small index.

### Why we need it

Comparing a question with every chunk one by one is fine for a few thousand chunks, slow for millions.
A store also keeps the index between runs and knows which documents changed.

### Simple explanation

```ts
// One interface, three stores (packages/rag-engine/src/store/store.ts, shortened).
interface VectorStore {
  replaceDocument(doc: DocumentRecord, chunks: StoredChunk[]): Promise<void>; // all chunks at once
  vectorsByHash(hashes: string[]): Promise<Map<string, Float32Array>>; // skip re-embedding unchanged chunks
  keywordSearch(query: string, limit: number, filter?: SearchFilter): Promise<Hit[]>; // BM25
  vectorSearch(vector: Float32Array, limit: number, filter?: SearchFilter): Promise<Hit[]>; // cosine
  counts(): Promise<StoreCounts>; // documents, chunks, vectors (0 in a keyword-only index)
}
```

The same contract tests run against each implementation, so swapping the store cannot change results
silently.

### Analogy

A warehouse with an index card for every box, filed by what is inside. Small shops keep the cards in a
shoebox (SQLite); big ones use a proper filing system (pgvector).

### Diagram

```mermaid
flowchart TB
  I[indexer] --> S{{VectorStore interface}}
  SR[search] --> S
  S --> SQ["SQLite: the default, a file"]
  S --> MEM["memory: unit tests"]
  S --> PG["pgvector: the Docker stack"]
  CT["one contract test suite"] -. runs against .-> SQ
  CT -.-> MEM
  CT -.-> PG
```

### Real-world example

A team moved their index from an in-memory list to a vector database. Results changed, because the
database normalised vectors and the old code did not. A shared contract test suite would have shown the
difference before the switch.

### Enterprise and production example

Teams pick a store by size and operations: a file or Postgres extension for thousands of chunks, a
managed vector database for millions. Whatever they pick sits behind an interface with contract tests.

### In this repository

- `packages/rag-engine/src/store/`: `sqlite.ts` (the default, Node's own SQLite), `memory.ts` ([unit tests](../../glossary.md#unit-test))
  and `pgvector.ts` (the Docker stack's `rag-db`), all implementing `VectorStore`.
- `store/contract.ts` is the shared contract: `tests/store.contract.test.ts` runs it in the unit tests,
  and `packages/data-framework/tests/postgres/rag-store.spec.ts` runs it against pgvector, which the
  Compose and Kubernetes stacks both provide (`RAG_TEST_DATABASE_URL`).
- The store records each document's content hash and keeps vectors by chunk hash, so re-indexing
  touches only what changed.

### When to use it and when not to

- A file-based store for a repository-sized index.
- A database store when several processes share the index or it grows large.
- Not a new database for a few hundred chunks.

### Advantages and disadvantages

| Advantages                                       | Disadvantages                                                  |
| ------------------------------------------------ | -------------------------------------------------------------- |
| Fast nearest-neighbour search, kept between runs | One more system to run and back up (database stores)           |
| Swappable behind one interface                   | Each store behaves slightly differently without contract tests |

### Common mistakes

1. Mixing vectors from two embedding models in one store.
2. No contract tests, so a store swap changes results.
3. Re-embedding everything on each run instead of only changed documents.

### Best practices

- Record the embedding model and dimensions in the index.
- Use content hashes to skip unchanged documents.

### Production recommendations

Choose the simplest store that fits, keep it behind an interface with contract tests, and rebuild the
index when the embedding model changes.

### Told three ways

- **To a junior engineer:** a vector store keeps chunks and finds the closest ones to a question.
- **To a senior engineer:** one VectorStore interface, SQLite, memory and pgvector implementations,
  shared contract tests, hash-based incremental indexing.
- **In an interview:** "The index sits behind a VectorStore interface. SQLite is the default, memory is
  for unit tests and pgvector runs in the Docker stack. One contract suite runs against all three, and
  documents are re-indexed only when their hash changes."

### Questions

- **Interview:** Why one contract test suite for every store?
  <details><summary>Answer</summary>So swapping stores cannot change results without a failing test.</details>
- **Coding:** What does `counts().vectors === 0` tell you?
  <details><summary>Answer</summary>The index is keyword-only: no chunk has an embedding.</details>
- **Scenario:** After switching embedding models, search returns nonsense. Why?
  <details><summary>Answer</summary>Old and new vectors are mixed; re-embed everything with the new model.</details>

## Concept: agents, tool calling, planning and MCP

### What it is

An **agent** is a model that can call **tools** (functions with typed inputs) in a loop. It reads the
task, asks for a tool call, gets the result, and decides what to do next, until it answers. This is
**function calling**. **Planning** breaks a goal into steps; some steps are rules, some are model calls.
The **Model Context Protocol** (MCP) is a standard way to offer tools to any model client.

### Why we need it

Some questions need facts the model cannot know without looking: the last run's failures, a [flaky](../../glossary.md#flaky-test)
test's history, the knowledge index. Tools let it look; the runtime around it decides what it may do.

### Simple explanation

```ts
// A tool: a name, a description, a zod input schema, and whether it reads or writes.
interface AgentTool<I, O> {
  name: string;
  description: string;
  input: z.ZodType<I>;
  kind: 'read' | 'write';
  run(input: I): Promise<O>;
}

// runAgent enforces the rules, not the model:
//  - at most maxToolCalls (default 6) tool calls, then the model must answer;
//  - a write tool runs only if a person approves that exact call (default: never);
//  - a tool that throws returns its error to the model as data;
//  - prompts and tool results are masked and scanned for injection;
//  - the answer must match the output schema.
const result = await runAgent({ agent: 'triage', system, prompt, tools, output: triageSchema });
```

### Analogy

A new hire with a badge: they may read any file in the office (read tools). Signing a contract
(write tool) needs a manager's signature for that exact contract, and their day has a fixed number of
errands (the budget).

### Diagram

```mermaid
sequenceDiagram
  participant R as runAgent
  participant M as model
  participant T as tools
  participant P as person
  R->>M: system, prompt (masked, scanned)
  M->>R: call run_failures(...)
  R->>T: read tool: run it
  T-->>R: result (scanned for injection)
  R->>M: result as data
  M->>R: call a write tool
  R->>P: approve this exact call?
  P-->>R: no (the default)
  R->>M: denied
  M->>R: final answer (must match the schema)
```

### Real-world example

A team gave an agent a "comment on the [pull request](../../glossary.md#pr)" tool with no approval. A test log containing
injected text made it post a misleading comment. Requiring approval for every write, and treating tool
results as data, would have stopped it.

### Enterprise and production example

Teams give agents read tools freely and write tools behind approval, and cap steps and tokens. They log every
call with its cost, and expose shared tools once through an MCP server rather than per agent.

### In this repository

- `packages/ai-agents/src/tools.ts`: `AgentTool` with `kind: 'read' | 'write'`, and `denyWrites`, the safe
  default approver. `runtime.ts`'s `runAgent` enforces the budget, approval, guardrails and schema.
- `src/retrieve.ts`: the `retrieve` tool, so an agent searches the knowledge index before answering;
  only when RAG is on and an index exists.
- Planning: `src/orchestrate/plan.ts` runs one story through nine fixed steps (requirement, plan,
  generate, execute, triage, [bug](../../glossary.md#bug), heal, report, release). The test plan there is written by rules from
  the story's conditions, so the run works with [AI](../../glossary.md#ai) off.
- MCP: `packages/mcp-server/src/server.ts` registers tools such as `list_runs`, `run_failures`,
  `flaky_tests`, `triage_failures`, `make_test_data` and `knowledge_search` for any MCP client.
- ADR 0014 and ADR 0021 record the agent decisions: rules first, then the model.

### When to use it and when not to

- An agent when the task needs to look things up before answering.
- Fixed steps (a plan) when the order is known; the model only where judgement is needed.
- Not an agent with write tools and no approval.

### Advantages and disadvantages

| Advantages                                  | Disadvantages                                   |
| ------------------------------------------- | ----------------------------------------------- |
| Answers use live facts from tools           | More calls: slower and costlier than one prompt |
| One MCP server offers tools to every client | Tool results are a new path for injected text   |

### Common mistakes

1. Unlimited tool calls, so a confused agent loops.
2. Write tools without approval.
3. Tool descriptions so vague the model picks the wrong one.

### Best practices

- Read tools by default; writes only with approval of the exact call.
- Validate every tool input with a schema, and the final answer too.

### Production recommendations

Budget steps and tokens, log every tool call with its input and status, review denied and failed calls,
and evaluate agents on labelled cases before changing models or prompts.

### Told three ways

- **To a junior engineer:** an agent is a model that can use tools, within rules the program sets.
- **To a senior engineer:** typed read and write tools, a runtime that enforces budget, approval,
  guardrails and output schema, fixed-step orchestration, MCP for shared tools.
- **In an interview:** "Our agents run through one runtime that enforces the rules, not the model. It
  allows six tool calls, writes only with approval of the exact call, masks and scans every prompt and
  tool result, and validates the answer against a schema. The MCP server exposes the same tools, such as
  run failures and knowledge search, to any client."

### Questions

- **Interview:** Who decides whether a write tool runs?
  <details><summary>Answer</summary>The runtime, through an approver; by default the answer is no.</details>
- **Coding:** What happens when a tool throws?
  <details><summary>Answer</summary>The error goes back to the model as data, and the run continues.</details>
- **Scenario:** An agent keeps calling the same tool. What stops it?
  <details><summary>Answer</summary>The tool-call budget: over it, the tool is not run and the model must answer.</details>

## Exercises

1. Pick three golden questions in `packages/rag-engine/eval/golden.jsonl` and find their answers by hand.
2. List the MCP server's tools and say which are read-only.

## Hands-on lab

Run `pnpm aiqa rag index`, then `pnpm aiqa rag search "why kind and Helm"`, and compare the top passages
with ADR 0009. Then run `pnpm rag:eval --embedder none` and read the per-question results.

## Mini project

Write a read tool for an agent, "count failures by suite", with a [zod](../../glossary.md#zod) input, and a unit test that runs it
through `runAgent` with a fake model.

## Quiz

1. What merges the keyword and vector rankings? <details><summary>Answer</summary>Reciprocal rank fusion.</details>
2. What is the default store? <details><summary>Answer</summary>SQLite.</details>
3. What is the default approver for writes? <details><summary>Answer</summary>`denyWrites`: never.</details>

## Flashcards

| Front                  | Back                                                    |
| ---------------------- | ------------------------------------------------------- |
| RAG                    | Retrieve passages, then answer from them with citations |
| BM25                   | Keyword ranking                                         |
| Reciprocal rank fusion | Merges ranked lists without comparing their scores      |
| Vector store           | Keeps chunks and vectors; finds the nearest             |
| MCP                    | A standard way to offer tools to model clients          |

## Summary

RAG finds your own passages and makes the model answer from them with citations; recall is measured and
gated. Vector stores keep the index behind one interface with contract tests. Agents call typed tools in
a loop, inside a runtime that enforces budgets, approval and schemas, and MCP offers tools to any client.

## Revision

In a week, draw the RAG pipeline and the agent loop from memory.

## See also

- Next in the course: AI 3, evaluation, guardrails and hallucination.
- [RAG for testers](../../14-rag-for-testers.md) and [Agentic AI for testers](../../15-agentic-ai-for-testers.md).
