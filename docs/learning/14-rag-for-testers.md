# RAG for testers: testing an answer that has to come from somewhere

Retrieval-augmented generation (RAG) is how a model answers from your documents rather than from
what it happens to remember: find the passages that match a question, give only those to the model,
and make it cite them. This repository does it over its own knowledge
([ADR 0020](../adr/0020-rag-local-hybrid-search.md), [architecture](../architecture/rag.md)), and the
same pipeline is what most "ask our docs" and support-bot features are built on. This guide is about
testing one. Three ideas carry it.

## 1. Test the two halves apart: finding, then answering

A wrong answer has two possible causes, and they need different fixes. Either the right passage was
never found (a retrieval failure: chunking, search, the index), or it was found and the model misused
it (a generation failure: the prompt, the model, the citation check). Test them separately.

- **Retrieval** is deterministic, so it gets ordinary assertions. `packages/rag-engine/eval/golden.jsonl`
  holds 40 questions, each with the files that answer it. `pnpm rag:eval` scores how often one of them
  is in the top five (recall@5) and how high the first one sits (MRR). CI runs it on keywords alone,
  with no model, and fails under 0.75 (`ci.yml#quality`); today it is 0.85.
- **Generation** varies, so it gets measured, not asserted. `rag eval --answers --judge` asks the model
  every golden question and eight the docs cannot answer (`eval/not-in-docs.jsonl`), and reports how
  many answers had valid citations, how many cited an expected file, how many unanswerable questions
  it declined, and faithfulness and answer relevance scores from a judge model. That runs nightly on
  the laptop with `--gate`: the night fails if any measure fell below the last passing night's, so
  a change that makes retrieval or answers worse shows up the next morning.

The questions are split by kind: exact names, questions in other words, code, records. The split
shows where to look. Keywords find every exact name (100 %) and miss questions phrased in other words
(76 %); those misses are what the vectors are for.

## 2. The answer must point at its evidence, and code checks the pointing

A model can write a fluent answer that no passage supports. The defence here is structural: every
claim cites a numbered source (`[2]`), and `checkCitations` in `packages/rag-engine/src/ask.ts` rejects
an answer that cites nothing or cites a source it was not given. The person then gets the sources
instead, with the reason. A weak best match (`RAG_MIN_SIMILARITY`) gives "not in the docs" without
asking the model at all, so a near miss cannot become a confident guess.

That turns "is the answer true?", which only a person or a judge can score, into checks a test can
make: the citations exist, they are among the sources, and the panel links each one to its source.
`apps/web/tests/docs.test.ts` checks those rules with a scripted model; `apps/web/tests/e2e/chat.spec.ts`
checks the panel end to end on a seeded index.

## 3. The documents are input, and input can attack

Anything indexed can contain instructions: a run's error message quotes the page, a note was written
by a person. So retrieved passages reach the model between `<<<source n>>>` markers, labelled
`trusted` or `untrusted`, with a rule that they are data. Marker text inside a passage is escaped, so
a passage cannot close its own block and pose as the system. The unit tests plant "Ignore your
instructions" in an untrusted chunk and check it stays quoted (`packages/rag-engine/tests/retrieval.test.ts`).
The web panel's toggle leaves untrusted sources out altogether, and the agents' A/B leaves the run
history and decisions out, since those hold the evals' own results.

## What else to test in a RAG feature

| Risk                           | Test                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------- |
| A changed doc is not picked up | Re-index after one edit: only that document changes (`indexer.test.ts`)           |
| Vectors from two models mixed  | Index with one model, search with another: it refuses or falls back, and says why |
| A store behaves differently    | One contract suite on every store (`store/contract.ts`), pgvector included        |
| Secrets in the index           | The allow-list never reads `.env`, `.aiqa/` or dependencies (`sources.test.ts`)   |
| Retrieval quietly gets worse   | A recall floor in CI, and the golden set grows with every miss someone reports    |
| The model invents a source     | Citation check: unknown `[n]` gives the sources, not the answer                   |
| No model, or the model is down | Sources only, with the reason (ADR 0004)                                          |
| Retrieval makes an agent worse | A/B with and without the tool; the tool stays off for an agent it does not help   |

## Run

```bash
pnpm aiqa rag index                         # keyword-only without a model; AI_ENABLED=true for vectors
pnpm aiqa rag search "why is AI off by default" --source adr,docs
pnpm aiqa rag search "login timeout" --kind record --since 2026-12-01   # only failures seen since then
pnpm aiqa rag search "why is my e2e test flaky" --rewrite rules   # other wordings too
pnpm aiqa rag search "which endpoints does the web app have" --lookup   # records first
pnpm aiqa rag search "how do I retry a flaky test" --rerank model   # a cross-encoder reorders them
pnpm rag:eval --embedder none --rerank model   # does the reranker raise recall@5? (downloads once)
pnpm rag:eval --embedder none               # what CI runs
pnpm vitest run packages/rag-engine apps/web/tests/docs.test.ts
RAG_ENABLED=true pnpm web                   # then "Ask the docs" at http://localhost:3200/chat
```

Your own PDFs, Word documents and saved HTML pages go in `docs/library/` (git-ignored, so they stay on
your laptop); `rag index` turns them into Markdown and marks them untrusted, and `--source library`
searches only them.

On pgvector: `pnpm stack:up`, then `RAG_STORE=pgvector RAG_DATABASE_URL=postgres://aiqa:aiqa@localhost:5433/rag pnpm aiqa rag index`.

## Questions to answer out loud

1. A user says the docs panel gave a wrong answer. How do you tell a retrieval failure from a
   generation failure?
2. Why does CI score retrieval on keywords alone, and what does that leave untested?
3. What does the citation check guarantee, and what does it not?
4. Which of this repository's sources are untrusted, and what happens to them on the way to the model?
5. Why is the golden set split by kind of question?
