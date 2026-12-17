---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
'@aiqa/shared': minor
---

An opt-in reranker for the knowledge search (Phase 11, Sprint A5), off by default: a cross-encoder
run on the CPU by Transformers.js (`@huggingface/transformers`, Apache-2.0) reorders the search's
candidates before they are cut to topK. `aiqa rag search` and `aiqa rag eval` take `--rerank model`;
the model is `RAG_RERANK_MODEL` (`Xenova/bge-reranker-base` by default), downloaded to
`.aiqa/rag/models` on first use. A reranker that fails keeps the search order and says why.
