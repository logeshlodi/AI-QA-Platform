# order-service

A small, real system for the data and messaging suites to test. It is not a product; it exists
so the tests have something with genuine moving parts.

```
orders.placed (Kafka) -> validate -> payment gateway: authorise the total (when PAYMENT_URL is set)
                                  -> Postgres, one transaction: order + lines, reserve stock, outbox rows
                                  -> MongoDB: audit trail (received, confirmed or rejected)
outbox relay -> Kafka: orders.confirmed | orders.rejected   (orders.dlq is sent directly)
             -> RabbitMQ: orders.events (order.confirmed | order.rejected | order.dead-lettered)
             -> payment gateway: void, when an approved order was then rejected (no stock)
```

- Invalid JSON, schema failures and totals that do not match the lines go to `orders.dlq` with a reason.
- A redelivered order (same id) changes nothing: `ON CONFLICT DO NOTHING` in Postgres, a unique index in MongoDB.
- If any line cannot be reserved (unknown SKU, not enough stock) no stock moves and the order is stored as rejected.
- The three partitions of `orders.placed` are handled in parallel, one message at a time within each, so
  everything about one order (keyed by its id) stays in order. Offsets are committed after handling.
  Stock is reserved in SKU order so concurrent orders cannot deadlock; a deadlock victim is retried.
  `PARALLEL_PARTITIONS=false` handles one message at a time overall, to compare.
- `POST /orders` (checked against the same contract, published to `orders.placed`, answers 202),
  `PUT /products/:sku` (create or replace a product; no authentication, a demo service),
- `GET /health`, `GET /orders/:id` on port 8080 inside the stack (published as 8088 on your machine); OpenTelemetry metrics in Prometheus format on 9464 `/metrics`.

- A gRPC API on port 50051 (`proto/orders.proto`): `PlaceOrder` and `GetOrder` do what `POST /orders`
  and `GET /orders/:id` do, against the same contract; `WatchOrder` streams an order's status until it
  is decided, bounded by the client's deadline.
- With `RABBITMQ_URL` set, every outcome is also published on the RabbitMQ topic exchange
  `orders.events`: persistent, JSON, the order id as message id, after the broker confirms. Kafka stays
  the record (`src/notifications.ts`).
- **Transactional outbox** (`src/outbox.ts`): the events of a decision are rows written in the same
  transaction as the order, then sent by a relay, so a crash between commit and publish loses nothing.
  Events leave in the order they were decided; a row that fails is retried with a backoff (Kafka and
  RabbitMQ rows forever, a payment void ten times). Delivery is at-least-once, so readers deduplicate
  on the order id. `outbox_pending` and `outbox_oldest_seconds` show a backlog.
- **Payments, a saga** (`src/payments.ts`): with `PAYMENT_URL` set, an order's total is authorised before
  stock is reserved. A decline (or a gateway that cannot answer) rejects the order and moves no stock;
  an approval followed by a rejection (no stock) is undone by a void through the outbox, the saga's
  compensation. Each call has a timeout (`PAYMENT_TIMEOUT_MS`), retries on timeouts, 5xx and 429
  (`PAYMENT_RETRIES`, with the order id as idempotency key), a circuit breaker
  (`PAYMENT_BREAKER_FAILURES` failures open it for `PAYMENT_BREAKER_OPEN_MS`) and a bulkhead
  (`PAYMENT_MAX_CONCURRENT` calls at once, `PAYMENT_MAX_QUEUED` waiting). Metrics:
  `payment_call_seconds`, `payment_circuit_state` (0 closed, 1 half-open, 2 open), `payment_bulkhead_peak`.
  In the stack the gateway is WireMock behind Toxiproxy (`infrastructure/docker/wiremock/README.md`).

Runs in the Docker stack: `npx pnpm stack:up` (see the root README).

## HTTP API and contracts

`GET /openapi.json` serves the API's OpenAPI 3.1 document, built from the zod schemas the service
validates requests with (`src/api.ts`), so it cannot drift from the code. The Kafka events are built
only in `src/events.ts`; the Pact provider check (`packages/contract-tests`) calls the same functions.

What else a client can rely on (Phase 9):

- **Conditional requests:** `GET /orders/:id` and a customer's orders carry an `ETag`; send it back in
  `If-None-Match` and an unchanged answer is `304` with no body. A customer's next page is in the
  `Link` header (`rel="next"`).
- **Schema migrations:** numbered, each with an up and a down (`src/schema.ts`), applied by
  `src/migrations.ts` in one transaction under an advisory lock and recorded in `schema_migrations`;
  the service migrates to the latest at start-up. `migrateTo(client, n)` goes up or down to version
  `n` (0 is empty). A database made before migrations were numbered is brought under them as it is,
  since every up is safe to run again.
- **Filtering and sorting:** a customer's orders take `?status=confirmed|rejected` and
  `?sort=-createdAt` (newest first, the default) or `createdAt`; the `Link` keeps both, a cursor only
  runs the way it was made, and an unknown parameter is refused by name (`?stauts=` is a 400, not
  every order).
- **Optimistic locking:** `GET /products/:sku` has an `ETag`. `PUT` with `If-Match: <etag>` replaces
  only that version (412 when it changed meanwhile; the row is locked while checked, so two writers
  holding one ETag cannot both win); `If-None-Match: *` only creates.
- **Bulk upload:** `POST /products/import`, a CSV (`sku,name,priceCents,stock`) as multipart/form-data
  in the field `file`, up to 1 MB. Good lines are written in one transaction; bad ones come back by
  line number with the reason.
- **Asynchronous work:** `POST /orders` answers 202 with `Location: /orders/:id/status` and
  `Retry-After`. The status says `pending` until the order is decided, then `303 See Other` to the
  order. It is this process's memory: with several replicas, the status call must reach the one that
  took the order.
- **Quota:** a client that names itself with `x-client-id` gets `RATE_LIMIT` requests per
  `RATE_LIMIT_WINDOW_MS` (60 a minute), reported in `RateLimit-*` headers, then `429` with
  `Retry-After`. Anonymous callers, the load tests among them, are not counted.
- **GraphQL** (`src/graphql.ts`): `POST /graphql` for queries and mutations (`placeOrder`, `setStock`),
  WebSocket `/graphql` (graphql-transport-ws) for the `orderStatus` subscription, and the SDL at
  `GET /graphql/schema`. Depth at most 6 and cost at most 1000 per request, checked before anything
  runs; automatic persisted queries (SHA-256); `Product.stock` and `setStock` need `catalog-admin`,
  and a caller without it gets the rest of the answer with `FORBIDDEN` at that field.
- **Server-Sent Events:** `GET /orders/:id/events`, the WebSocket stream's twin over plain HTTP.
- **Problem details (RFC 9457):** errors as `application/problem+json` to a client that asks for
  them; every kind is explained in `docs/api-problems.md`.
- **Versions:** every route also answers under `/v1` and to an `api-version` header; any other
  version is a `400`.
- **Probes and shutdown:** `/livez` (alive) and `/readyz` (can take orders; false while starting and
  stopping). On SIGTERM the service stops taking connections, lets requests in flight finish for up to
  `SHUTDOWN_GRACE_MS` (5 s), then stops reading Kafka (`src/shutdown.ts`).
- **Webhooks:** a catalog admin registers a URL with `POST /webhooks` and is given a secret once;
  every order decision is POSTed there, signed the Standard Webhooks way, and retried with the same
  message id. Only hosts in `WEBHOOK_ALLOWED_HOSTS` may be called; empty turns webhooks off
  (`src/webhooks.ts`).
