---
name: extraction-gap-analyzer
description: 'Compare the domain memory with the code and list what has no record: endpoints, topics, schemas, config, services, plus stale records whose source moved.'
---

# Extraction gap analyzer

Find what the memory does not know, and what it knows wrongly.

## Steps

1. `pnpm knowledge:scan --dry-run` lists what the scanner would write now; compare ids with the stored
   records: new ids are gaps, vanished ids are stale.
2. `pnpm knowledge:check` reports records whose source file or line is missing.
3. Search for interfaces the scanner does not parse (new routers, topics in other files) and list them.
4. Rank: interfaces, schemas, rules, glossary. Hand the list to `domain-knowledge-looper`.
