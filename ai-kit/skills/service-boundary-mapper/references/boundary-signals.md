# Where boundaries show

- `package.json`: the name, and `@aiqa/*` dependencies (what it builds on).
- HTTP: an OpenAPI `paths:` block, route handlers, `createServer`.
- gRPC: `service X { rpc … }` in `.proto` files.
- Messaging: produced and consumed topics (`TOPICS`), RabbitMQ exchanges and routing keys.
- Callers: who uses its URL variable (`ORDER_SERVICE_URL`) or its client class.
