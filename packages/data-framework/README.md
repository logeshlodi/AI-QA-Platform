# @aiqa/data-framework

Postgres, MongoDB, Kafka, RabbitMQ and gRPC suites against `apps/order-service`, run by Playwright's test runner
(no browser). Start the stack first: `npx pnpm stack:up`, then `npx pnpm test:data`.
Or do both in containers with one command: `npx pnpm stack:test`.

| Folder                 | What it checks                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/postgres`       | Columns, check and foreign-key constraints (each in a rolled-back transaction), data-quality queries over every stored order; the service's schema applied again and into an empty schema, and the plan of a customer's order list (index, no sort)                                                                                 |
| `tests/mongodb`        | The unique index that makes audit writes idempotent; every audit document against a zod schema                                                                                                                                                                                                                                      |
| `tests/kafka`          | Topic layout; same key, same partition, same order                                                                                                                                                                                                                                                                                  |
| `tests/flows`          | Kafka in, Postgres and MongoDB, Kafka out: per-key ordering, confirmed, rejected for stock, unknown SKU, duplicate delivery, four dead-letter cases, metrics                                                                                                                                                                        |
| `tests/rabbitmq`       | The service's notifications (routing keys, persistent, message id, dead-lettered), and what a consumer relies on: nack and expiry to a dead-letter queue with `x-death`, redelivery after a lost consumer, mandatory returns, prefetch                                                                                              |
| `tests/grpc`           | The gRPC API from the service's own `.proto`: place and read an order (agreeing with HTTP), the `WatchOrder` stream, `INVALID_ARGUMENT`, `NOT_FOUND`, deadlines                                                                                                                                                                     |
| `tests/http`           | The HTTP API: products, orders, refusals; every response checked against the service's own OpenAPI document (`src/openapi.ts`); whole responses compared with redacted snapshots in `tests/__snapshots__`; the OWASP API Top 10 checks (`docs/security/owasp-api-top10.md`) and 60 seeded broken bodies that must never cause a 5xx |
| `tests/virtualisation` | WireMock stands in for a webhook receiver: a 503 then success, a dropped connection, and the retry gaps                                                                                                                                                                                                                             |
| `tests/faults`         | Toxiproxy between the service and its databases: slow Postgres, Postgres cut off then back, chaos with flapping MongoDB (own project, runs alone)                                                                                                                                                                                   |
| `tests/observability`  | The trace for one order in Jaeger, parent by parent, and the service's metrics in Prometheus                                                                                                                                                                                                                                        |

`postman/order-service.postman_collection.json` is the main journey as a Postman collection, for a
team that works in Postman: import it, or run it with Newman in Docker (`npx pnpm test:newman`, results
in `.aiqa/newman/`).

Patterns worth reading: test data from `@aiqa/test-data-engine` with a seed recorded on each test
(`AIQA_SEED` replays it); a worker-wide Kafka "tap" that reads output topics from the beginning so a
reply can never be missed; idempotency proved through the service's own metrics instead of a sleep.
