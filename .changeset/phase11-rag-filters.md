---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
'@aiqa/mcp-server': minor
---

Knowledge search can be filtered by kind of document and by date as well as by source and trust:
`rag search` and `rag ask` take `--kind`, `--since` and `--until`, and the MCP tool
`knowledge_search` takes `kind`, `since` and `until`. Each chunk now keeps its document's kind and
date; the first `rag index` after upgrading writes every document again to fill them in, without
embedding anything twice.
