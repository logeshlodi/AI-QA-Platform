---
name: schema-collection-extractor
description: 'Extract data models: zod schemas, database tables and Mongo collections, their fields, constraints and status enums, as data-model records.'
---

# Schema and collection extractor

Capture every shape data takes in a service.

## Steps

1. Run `pnpm knowledge:scan`; it records zod `z.object` schemas it can find mechanically.
2. Read the database code (`db.ts`, migrations): tables, columns, keys, CHECK constraints, indexes.
3. Read Mongo usage: collection names, document shape, indexes.
4. Link schemas to where they cross a boundary: HTTP body, topic message, table row.
5. Add `data-model` records with `details.fields` (name, type, constraints) and `event-schema` records for
   topic payloads. Validate with `pnpm knowledge:check`.
