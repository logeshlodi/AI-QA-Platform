---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
---

Domain lookups before search (Phase 11, Sprint A5), off by default: `lookupThenSearch()` looks a
question up in `memories/repo/domain` by the service and kind of record it names, puts up to three
records first, cited by their JSONL file and line and the code they came from, and fills the rest
with the usual search. `aiqa rag search` and `aiqa rag eval` take `--lookup`.
