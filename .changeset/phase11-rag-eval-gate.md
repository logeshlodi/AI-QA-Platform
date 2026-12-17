---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
---

The RAG eval reports context precision and context recall next to recall@5 and MRR, and with
`--judge` an answer relevance score next to faithfulness. `aiqa rag eval --gate` compares the run
with the last passing run in the same setup and fails when any measure dropped; the Jenkins agents
nightly runs with it.
