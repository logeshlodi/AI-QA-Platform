---
'@aiqa/ai-agents': patch
'@aiqa/rag-engine': patch
'@aiqa/cli': patch
---

The agents nightly no longer aborts in the test case to automation eval: a case starts only if the longest case so far still fits in the budget, and the spec judge is the judge model, as in `aiqa agents judge`. The RAG gate lets a retrieval measure fall by one question's worth (0.025), since the indexed files change between nights.
