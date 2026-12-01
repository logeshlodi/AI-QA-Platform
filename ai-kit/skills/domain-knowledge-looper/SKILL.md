---
name: domain-knowledge-looper
description: Run the extractors over the repository service by service, append validated JSONL records to memories/repo/domain, and track which services are done.
---

# Domain knowledge looper

Build the domain memory in passes, one service at a time, so each pass is checked.

## Steps

1. `pnpm knowledge:scan` writes the mechanical records (services, endpoints, topics, schemas, config,
   statuses).
2. Make a todo list of services (`service-boundary-mapper` if unsure what they are).
3. For each service, read its entry point, routes, consumers and models, and add the records the
   scanner cannot infer: `business-rule`, `state-machine`, `permission`, `integration`, `glossary`,
   `config-flag` meanings. Use the extractors (`schema-collection-extractor`, `scheduled-job-extractor`,
   `saga-extractor`, `pattern-extractor`) where they apply.
4. After each service: `pnpm knowledge:check`. Fix every problem before the next service.
5. Then `extraction-gap-analyzer`, then `memory-synthesizer`.
