# The loop, per service

1. `pnpm knowledge:scan` for the mechanical records.
2. Read the entry point, routes, consumers and models; add business rules, state machines,
   permissions, integrations, glossary terms. Each with `source.file` and `source.line`.
3. `pnpm knowledge:check`; fix every problem before the next service.
4. After the last service: extraction-gap-analyzer, then memory-synthesizer.
   Record ids: `<service>.<kind>.<slug>`; origin `manual` for what you write by hand.
