---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
'@aiqa/mcp-server': patch
---

Keyword search over the docs looks domain records up first and shows one passage per file. `rag eval`
measures the SQLite index people use, and `--questions holdout` scores 36 questions nobody tunes on.
