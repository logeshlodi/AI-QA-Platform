---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
---

Query rewriting and multi-query retrieval (Phase 11, Sprint A5), off by default: `multiQuerySearch()`
searches the question and up to three other wordings and merges the lists by reciprocal rank fusion.
`rulesRewriter` splits code names into words and swaps testing synonyms with no model;
`modelRewriter` asks the local model for wordings, checks its JSON with zod and falls back to the
rules. `aiqa rag search` and `aiqa rag eval` take `--rewrite none|rules|model`.
