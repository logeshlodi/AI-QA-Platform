---
name: service-boundary-mapper
description: 'Map the services and packages: what each owns, its public interface (HTTP, gRPC, topics, exports), what it depends on, and who calls it.'
---

# Service boundary mapper

Draw the lines between services before extracting details inside them.

## Steps

1. List deployable apps (`apps/*`) and libraries (`packages/*`) with their package.json name and purpose.
2. For each, the public interface: HTTP paths (`api.ts`), gRPC (`*.proto`), topics produced/consumed
   (`config.ts` TOPICS), exported API (`src/index.ts`).
3. Dependencies: workspace dependencies in package.json; runtime ones from config (databases, brokers).
4. Callers: search for the service's URL variables and client classes.
5. Write `service-boundary` records and a mermaid `flowchart LR` of the calls.
