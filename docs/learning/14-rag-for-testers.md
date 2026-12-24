# RAG for testers: testing an answer that has to come from somewhere

Chapter-template: v1

## About this chapter

- **Read time:** 45 minutes
- **Difficulty:** Advanced
- **Prerequisites:** [AI 2: RAG, vector stores and agents](courses/ai/02-rag-vector-stores-agents.md) and
  [Testing AI features](13-testing-ai-features.md)
- **Learning objectives:** by the end you can
  - tell a search failure from an answer failure;
  - read recall@5 and mean reciprocal rank (MRR), and say what each hides;
  - test that an answer points at real evidence.

[Retrieval-augmented generation](glossary.md#rag) (RAG) is how a model answers from your documents rather than from what it happens to remember. The feature finds the passages that match a question, gives only those to the model, and makes it cite them. This [repository](glossary.md#repository) does it over its own knowledge
([ADR 0020](../adr/0020-rag-local-hybrid-search.md), [architecture](../architecture/rag.md)), and the
same pipeline is what most "ask our docs" and support-bot features are built on. This guide is about
testing one. Three ideas carry it.

## 1. Test the two halves apart: finding, then answering

A wrong answer has two possible causes, and they need different fixes. Either the right passage was never found: a retrieval failure, in the splitting, the search or the index. Or it was found and the model misused it: a generation failure, in the prompt, the model or the citation check. Test them separately.

- **Retrieval** is deterministic, so it gets ordinary [assertions](glossary.md#assertion). `packages/rag-engine/eval/golden.jsonl`
  holds 40 questions, each with the files that answer it. `pnpm rag:eval` scores how often one of them
  is in the top five (recall@5) and how high the first one sits (MRR). [CI](glossary.md#ci) runs it on keywords alone,
  with no model, and fails under 0.75 (`ci.yml#quality`); on 24 December 2026 it was 0.80.
- **Generation** varies, so it gets measured, not asserted. `rag eval --answers --judge` asks the model every golden question and eight that the docs cannot answer (`eval/not-in-docs.jsonl`). It reports how many answers had valid citations, how many cited an expected file, and how many unanswerable questions were declined. A judge model adds scores for faithfulness and relevance. That runs weekly on the laptop with `--gate`. The run fails if any measure fell below the last passing one, so a change that makes retrieval or answers worse shows up.

The questions are split by kind: exact names, questions in other words, code, records. The split
shows where to look. Keywords find most exact names (94 %) and fewer of the questions phrased in other words (71 %). Those misses are what the vectors are for.

## 2. The answer must point at its evidence, and code checks the pointing

A model can write a fluent answer that no passage supports. The defence here is structural: every
claim cites a numbered source (`[2]`), and `checkCitations` in `packages/rag-engine/src/ask.ts` rejects
an answer that cites nothing or cites a source it was not given. The person then gets the sources
instead, with the reason. A weak best match (`RAG_MIN_SIMILARITY`) gives "not in the docs" without
asking the model at all, so a near miss cannot become a confident guess.

Only a person or a judge can score "is the answer true?". A test can check that the citations exist, that they are among the sources, and that the panel links each one to its source.
`apps/web/tests/docs.test.ts` checks those rules with a scripted model; `apps/web/tests/e2e/chat.spec.ts`
checks the panel end to end on a seeded index.

## 3. The documents are input, and input can attack

Anything indexed can contain instructions: a run's error message quotes the page, a note was written
by a person. So retrieved passages reach the model between `<<<source n>>>` markers, labelled
`trusted` or `untrusted`, with a rule that they are data. Marker text inside a passage is escaped, so
a passage cannot close its own block and pose as the system. The [unit tests](glossary.md#unit-test) plant "Ignore your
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
| No model, or the model is down | Sources only, with the reason ([ADR](glossary.md#adr) 0004)                       |
| Retrieval makes an agent worse | A/B with and without the tool; the tool stays off for an agent it does not help   |

## Questions to answer out loud

1. A user says the docs panel gave a wrong answer. How do you tell a retrieval failure from a
   generation failure?
2. Why does CI score retrieval on keywords alone, and what does that leave untested?
3. What does the citation check guarantee, and what does it not?
4. Which of this repository's sources are untrusted, and what happens to them on the way to the model?
5. Why is the golden set split by kind of question?

## Concept: testing the search and the answer apart

### What it is

A RAG feature has two halves. The search finds passages, and the model writes an answer from them.
Testing them apart means that each half has its own cases and its own score.

### Why we need it

Both halves fail with the same symptom: a wrong answer. The repairs are different. Changing the
prompt does not help when the right passage was never found.

### Simple explanation

Make a list of questions, each with the file that answers it. For the search, count how often that
file is among the first five results. That number is recall@5.

For the answer, give the model the right passages and check what it does with them. Add questions
that the documents cannot answer, and check that it says so.

### Analogy

A librarian and a writer. If the essay is wrong, ask first whether the right book was on the desk.
The comparison stops at honesty: a writer admits that a book is missing, and a model may not.

### Diagram

```mermaid
flowchart TD
  W[Wrong answer] --> F{Was the right passage found?}
  F -->|no| S[Search problem: splitting, words, index]
  F -->|yes| A[Answer problem: prompt, model, citation check]
  S --> R[Measure recall at 5]
  A --> C[Measure citations and declines]
```

### Real-world example

A help page bot tells a customer the wrong refund period. The right page exists, but it was split
in the middle of the table. No better model would have helped.

### Enterprise and production example

Teams add each wrong answer that a user reports to the list of questions. After a year the list
describes real use better than anything invented at the start.

### In this repository

- [`golden.jsonl`](../../packages/rag-engine/eval/golden.jsonl) holds the questions with the files
  that answer them.
- [`not-in-docs.jsonl`](../../packages/rag-engine/eval/not-in-docs.jsonl) holds questions the documents cannot
  answer.
- `pnpm rag:eval --embedder none` is what CI runs, with a lowest score of 0.75.
- [`holdout.jsonl`](../../packages/rag-engine/eval/holdout.jsonl) holds 36 questions that nobody tunes the search on (`--questions holdout`).

### When to use it and when not to

- Use it as soon as the feature has real documents.
- Use it before and after each change to splitting, search or prompt.
- Do not use one combined score to choose a repair; it does not say which half is weak.

### Advantages and disadvantages

| Advantages                                       | Disadvantages                               |
| ------------------------------------------------ | ------------------------------------------- |
| Points at the half to repair                     | Someone must write the questions            |
| The search half needs no model, so CI can run it | Recall says nothing about the final wording |

### Common mistakes

1. Writing questions with the same words as the documents. Real users use other words.
2. Leaving out questions with no answer.
3. Raising the number of passages until recall looks good. The model then drowns in text.

### Best practices

- Split the questions by kind: exact names, other words, code.
- Read the misses, not only the score.
- Keep the list in the repository, with a review for each change.

### Production recommendations

Set a lowest recall in CI. Compare the answer scores with the last good night, and record which
index and prompt produced them.

### Told three ways

- **To a junior engineer:** first check that the right page was found, then check what was
  written.
- **To a senior engineer:** evaluate retrieval deterministically with recall and rank; evaluate
  generation with citations, declines and a judged score.
- **In an interview:** "I test retrieval and generation separately, because a wrong answer has two
  causes. CI scores the search on forty questions without a model and fails under 0.75. The
  answers are measured in a weekly run, including questions the documents cannot answer."

### Questions

- **Interview:** What does recall@5 hide?
  <details><summary>Answer</summary>Where in the five the right passage was. MRR shows that.</details>
- **Coding:** Write one golden entry for "how do I shuffle the tests?".
  <details><summary>Answer</summary>The question, plus the guide or script that explains `pnpm test:shuffle` as the expected file.</details>
- **Scenario:** Recall is high and answers are still wrong. Where do you look?
  <details><summary>Answer</summary>At the answer half: the prompt, the order of passages, and the citation check.</details>

## Concept: citations that code can check

### What it is

A citation is a pointer from a claim to the passage that supports it. Code can check that each
pointer exists and leads to a passage the model was really given.

### Why we need it

A fluent answer hides missing support. "Is this true?" needs a person. "Does this pointer lead
anywhere?" needs three lines of code, and it stops many invented answers.

### Simple explanation

Number the passages. Ask for a number after each claim. Then check: is there at least one number,
and does each number exist? If not, show the passages instead of the answer, and say why.

### Analogy

Footnotes in an essay. A teacher can see at once that note 7 is missing, or that it names a book
nobody has. Whether the book supports the claim takes longer. The comparison stops there: code
does only the first check.

### Diagram

```mermaid
flowchart LR
  Q[Question] --> B{Best match strong enough?}
  B -->|no| N[Not in the docs]
  B -->|yes| M[Model writes with numbers]
  M --> C{Every number exists?}
  C -->|yes| A[Show the answer with links]
  C -->|no| S[Show the sources and the reason]
```

### Real-world example

An encyclopedia article with links to its sources can be checked by any reader. One without them
has to be believed.

### Enterprise and production example

In law and medicine, a tool that answers without a checked source is not allowed near a customer.
The link to the passage is the product; the sentence is a convenience.

### In this repository

- [`ask.ts`](../../packages/rag-engine/src/ask.ts) rejects an answer that cites nothing, or cites a
  source it was not given.
- [`docs.test.ts`](../../apps/web/tests/docs.test.ts) checks those rules with a scripted model.
- `RAG_MIN_SIMILARITY` stops a weak match before the model is asked.

### When to use it and when not to

- Use it whenever an answer must rest on given documents.
- Use it with a link that a person can follow.
- Do not use it as proof that the claim is true; a real source can still be misread.

### Advantages and disadvantages

| Advantages                                | Disadvantages                                      |
| ----------------------------------------- | -------------------------------------------------- |
| Cheap, exact and testable without a model | A valid pointer can support the wrong claim        |
| Gives the user a way to check             | Some good answers are refused for a missing number |

### Common mistakes

1. Checking only that the answer contains a number.
2. Hiding a refused answer without a reason.
3. Counting valid citations as correct answers in a report.

### Best practices

- Script a model that cites source 9 of 3, and check that it is refused.
- Show the passages when the answer is refused.
- Sample a few answers each week and read the passages behind them.

### Production recommendations

Count the refused answers. A sudden rise means that the model, the prompt or the index has
changed.

### Told three ways

- **To a junior engineer:** every claim needs a note, and every note must lead somewhere.
- **To a senior engineer:** structural citation checks are necessary, not sufficient; pair them
  with a faithfulness score and sampling.
- **In an interview:** "Each claim must cite a numbered passage, and code rejects numbers that
  were not given. That turns part of "is it true?" into a check a test can make. It does not prove
  that the passage supports the claim, so we also measure faithfulness."

### Questions

- **Interview:** What does the citation check not prove?
  <details><summary>Answer</summary>That the passage really supports the claim.</details>
- **Coding:** Write a unit test idea for an invented source.
  <details><summary>Answer</summary>Give three passages, script an answer with `[7]`, and expect the sources with a reason instead of the answer.</details>
- **Scenario:** A user shows a wrong answer with a valid citation. What next?
  <details><summary>Answer</summary>Read the cited passage. Either the document is wrong or the model misread it; add the case to the questions.</details>

## Exercises

1. For three wrong answers, say which half failed and how you would know.
2. Write two questions that the documents cannot answer.
3. Explain why passages are marked trusted or untrusted.

## Hands-on lab

Build the index without a model and ask it a few questions. Then run the check that CI runs. A
correct result: the score is above 0.75 and the misses are listed. The model options are optional
and slower.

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

Your own PDFs, Word documents and saved [HTML](glossary.md#html) pages go in `docs/library/` (git-ignored, so they stay on
your laptop); `rag index` turns them into Markdown and marks them untrusted, and `--source library`
searches only them.

On pgvector: `pnpm stack:up`, then `RAG_STORE=pgvector RAG_DATABASE_URL=postgres://aiqa:aiqa@localhost:5433/rag pnpm aiqa rag index`.

## Mini project

Take ten questions that a new colleague asked you about this repository. Add the file that answers
each one, run the search on them, and write down which kind of question fails most.

## Quiz

`pnpm aiqa quiz --topic rag` asks more questions on this subject. Three to start with:

1. What does recall@5 count? <details><summary>Answer</summary>How often a right file is among the first five results.</details>
2. Why does CI use keywords only? <details><summary>Answer</summary>That needs no model and gives the same result each time.</details>
3. What happens when the best match is weak? <details><summary>Answer</summary>The answer is "not in the docs", and no model is asked.</details>

## Flashcards

| Front          | Back                                                 |
| -------------- | ---------------------------------------------------- |
| Retrieval      | Finding the passages for a question                  |
| Recall@5       | Share of questions with a right file in the top five |
| MRR            | How high the first right result sits, on average     |
| Citation check | Code that confirms each pointer is real              |

## Summary

Ask first whether the right passage was found. Measure both halves. Demand citations and check
them with code, and treat documents as input that can attack.

## Revision

In a week, draw the path from a wrong answer to its cause without looking.

## See also

- ADR [0020](../adr/0020-rag-local-hybrid-search.md) and the
  [RAG architecture](../architecture/rag.md).
- Next: [Agentic AI for testers](15-agentic-ai-for-testers.md).
