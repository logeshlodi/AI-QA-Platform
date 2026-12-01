# Repository memory

What assistants (and people) should know about this repository before changing it, kept as data so it
can be checked.

- `domain/` holds one JSON-lines file per kind of fact (`endpoint.jsonl`, `business-rule.jsonl`, …).
  Each record cites the file and line it comes from. Shape: `scripts/ai-kit/knowledge/schema.mjs`.
- Records with `"origin":"scan"` are written by `pnpm knowledge:scan` from the code; do not edit them,
  change the code and scan again. Records with `"origin":"manual"` are written by people or by the
  `domain-knowledge-extractor` agent, for facts the scanner cannot read (rules, state machines,
  permissions, integrations, schedules, glossary).
- `domain/domain-summary.md` is the token-budgeted digest to read first (`pnpm knowledge:summary`).
- `pnpm knowledge:check` validates every record; CI runs it.
