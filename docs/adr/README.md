# Architecture decision records

Short records of the decisions that shape this repository: what the situation was, what was
decided, and what it costs. A new decision gets the next number; a reversed one stays, marked superseded.

| #                                                            | Decision                                                                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| [0001](0001-pnpm-workspace-and-catalog.md)                   | pnpm workspace with one version catalog                                                           |
| [0002](0002-fixtures-for-dependency-injection.md)            | Playwright fixtures for dependency injection                                                      |
| [0003](0003-healing-never-rewrites-source.md)                | Self-healing never rewrites source code                                                           |
| [0004](0004-ai-optional-local-and-checked.md)                | AI is optional, local by default, and never trusted as is                                         |
| [0005](0005-docker-compose-not-testcontainers.md)            | Docker Compose for the data stack, not Testcontainers                                             |
| [0006](0006-run-history-sqlite-with-json-fallback.md)        | Run history in Node's built-in SQLite, with a JSON fallback                                       |
| [0007](0007-platformatic-kafka.md)                           | @platformatic/kafka instead of kafkajs                                                            |
| [0008](0008-parallel-partitions-ordered-locks.md)            | Parallel partitions, in order within each, stock locked in SKU order                              |
| [0009](0009-kind-helm-and-test-jobs.md)                      | kind, one Helm chart, and tests as Kubernetes Jobs                                                |
| [0010](0010-test-metrics-through-pushgateway.md)             | Test results reach Prometheus through a Pushgateway                                               |
| [0011](0011-contracts-openapi-and-pact.md)                   | Contracts: an OpenAPI document generated from zod, and Pact for the consumers                     |
| [0012](0012-oauth-keycloak-for-product-writes.md)            | OAuth 2.0 bearer tokens from Keycloak for product writes                                          |
| [0013](0013-security-gates-in-ci.md)                         | Security gates: licences, known vulnerabilities, and a ZAP scan of our own API                    |
| [0014](0014-agents-rules-first-on-the-ai-sdk.md)             | Agents: rules first, on the AI SDK, with a budget, approval and a log                             |
| [0015](0015-one-nextjs-app-and-stories-for-components.md)    | One Next.js app on Keycloak, and component tests on Playwright's stories                          |
| [0016](0016-chat-over-mcp-with-approval-and-a-stub-model.md) | The chat: MCP tools in process, every write held for a person, a stub model for the specs         |
| [0017](0017-what-the-platform-leaves-out.md)                 | What the platform leaves out, on purpose, and what would change that                              |
| [0018](0018-page-objects-app-actions-screenplay.md)          | Page objects for screens, app actions for setup, no screenplay (the three compared on one task)   |
| [0019](0019-appium-for-mobile-and-cloud-grids-on-demand.md)  | Appium for mobile rather than Espresso or XCUITest directly; cloud grids on demand only           |
| [0020](0020-rag-local-hybrid-search.md)                      | Retrieval: a local index in Node's SQLite, hybrid search, answers that must cite (accepted)       |
| [0021](0021-agent-runtime-patterns.md)                       | Agent runtime patterns: workflows, checkpoints, a supervisor and a critic on our own runtime      |
| [0022](0022-integrations-dry-run-first.md)                   | Integrations: one adapter interface, dry run first, hosts from settings, recorded responses in CI |
| [0023](0023-hosted-providers-behind-the-switch.md)           | Hosted model providers behind the switch, keys optional, the cost of each call                    |
