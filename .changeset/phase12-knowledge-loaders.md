---
'@aiqa/integrations': minor
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
'@aiqa/shared': minor
---

Tracker knowledge in the knowledge index (Phase 12, Sprint I2): `aiqa rag sync` fetches Jira issues
(`RAG_JIRA_JQL`), Confluence pages (`RAG_CONFLUENCE_SPACES`) and the repository's GitHub Wiki into
`.aiqa/knowledge/` with reads only, fetching only what changed since the last sync. `rag index` and
`rag status` read them for the sources `RAG_SOURCES` names, as untrusted documents; with it empty
(the default) the index is unchanged.
