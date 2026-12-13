---
'@aiqa/web': minor
'@aiqa/rag-engine': minor
'@aiqa/dashboard': minor
'@aiqa/interview-learning': minor
'@aiqa/shared': minor
---

"Ask the docs" on the web app's chat page (Phase 10 R4): a question answered from the knowledge index
with every `[n]` linked to its source, the sources alone with the reason when no model is available,
and a toggle that leaves untrusted sources out. `@aiqa/rag-engine/serve` is a slim entry for servers
that ask but do not index. The quiz gains the `rag` topic with 25 questions, and tests can be tagged
`@rag`. ADR 0020 is accepted; `docs/architecture/rag.md` and learning guide 14 explain the pipeline.
