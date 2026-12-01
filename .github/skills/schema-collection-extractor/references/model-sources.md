# Where data shapes live

- zod schemas (`z.object`) at boundaries: HTTP bodies, messages, files, model output.
- SQL: `CREATE TABLE` with columns, keys, CHECK constraints, indexes (`db.ts`, migrations).
- MongoDB: collection names in code, document shape, indexes (`createIndex`).
  Record kinds: `data-model` for stored shapes, `event-schema` for what crosses a boundary.
  Constraints are part of the shape: record them in `details.fields`.
