# Testing types

Every kind of testing this repository does, where an example lives and which CI job runs it. It is
a living list: `scripts/tests/testing-types.test.ts` reads this table on every CI run and fails when a
`running` row names a file that is not there or a CI job that does not exist. `planned` rows are the
types still to build (Phase 9 of the roadmap); the phase is done when none is left
(`AIQA_TESTING_TYPES_STRICT=1 pnpm vitest run scripts/tests/testing-types.test.ts`).

How to read a row:

- **Example**: one or more paths, each in backticks, relative to the repository root. A folder means
  every spec in it.
- **CI**: `<workflow>.yml#<job>` for GitHub Actions, or `jenkins:<Jenkinsfile>` for a laptop
  pipeline. One is enough; several are separated by commas. `on demand: …` marks a type that needs
  something CI does not have (the whole stack beside an emulator) and says how to run it.
- **Status**: `running` (an example exists and CI runs it) or `planned` (not built yet).

## Functional

| Type                                                                                          | Example                                                                                                                                                                     | CI                                     | Status  |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------- |
| Unit                                                                                          | `packages/self-healing-engine/tests`, `packages/reporting-engine/tests`                                                                                                     | `ci.yml#quality`                       | running |
| Mutation                                                                                      | `stryker.config.mjs`                                                                                                                                                        | `mutation.yml#mutation`                | running |
| Component (React, per story)                                                                  | `packages/dashboard/tests`                                                                                                                                                  | `ci.yml#components`                    | running |
| API: REST                                                                                     | `packages/api-framework/tests/restful-booker`                                                                                                                               | `ci.yml#api`                           | running |
| API: GraphQL                                                                                  | `packages/api-framework/tests/graphql`                                                                                                                                      | `ci.yml#api`                           | running |
| API: SOAP                                                                                     | `packages/api-framework/tests/soap`                                                                                                                                         | `ci.yml#api`                           | running |
| API: gRPC                                                                                     | `packages/data-framework/tests/grpc`                                                                                                                                        | `ci.yml#data`                          | running |
| API: schema check against OpenAPI                                                             | `packages/data-framework/tests/http/openapi.spec.ts`                                                                                                                        | `ci.yml#data`                          | running |
| API versioning, readiness, graceful shutdown                                                  | `packages/data-framework/tests/http/versioning.spec.ts`, `apps/order-service/tests/shutdown.test.ts`                                                                        | `ci.yml#data`, `ci.yml#quality`        | running |
| API auth: every kind of token                                                                 | `packages/data-framework/tests/http/token-kinds.spec.ts`, `packages/data-framework/tests/http/auth.spec.ts`, `apps/order-service/tests/auth.test.ts`                        | `ci.yml#data`, `ci.yml#quality`        | running |
| API: HTTP behaviour (paging, filtering and sorting, ETag, If-Match, 429, multipart, 202, SSE) | `packages/data-framework/tests/http/http-behaviour.spec.ts`, `apps/order-service/tests/http-behaviour.test.ts`, `packages/data-framework/tests/http/http-features.spec.ts`  | `ci.yml#data`, `ci.yml#quality`        | running |
| API: webhooks                                                                                 | `packages/data-framework/tests/http/webhooks.spec.ts`, `apps/order-service/tests/webhooks.test.ts`                                                                          | `ci.yml#data`, `ci.yml#quality`        | running |
| API: problem details (RFC 9457)                                                               | `packages/data-framework/tests/http/problem-details.spec.ts`                                                                                                                | `ci.yml#data`                          | running |
| API: GraphQL depth                                                                            | `packages/api-framework/tests/graphql/depth.spec.ts`                                                                                                                        | `ci.yml#api`                           | running |
| API: mocking from OpenAPI (Prism)                                                             | `packages/contract-tests/tests/mock/storefront-on-prism.test.ts`                                                                                                            | `ci.yml#contracts`                     | running |
| API: Postman collection with Newman                                                           | `packages/data-framework/postman/order-service.postman_collection.json`, `scripts/newman.mjs`                                                                               | `ci.yml#contracts`                     | running |
| Integration: Postgres                                                                         | `packages/data-framework/tests/postgres`                                                                                                                                    | `ci.yml#data`                          | running |
| Integration: MongoDB                                                                          | `packages/data-framework/tests/mongodb`                                                                                                                                     | `ci.yml#data`                          | running |
| Integration: Kafka                                                                            | `packages/data-framework/tests/kafka`                                                                                                                                       | `ci.yml#data`, `ci.yml#data-kafka-4-2` | running |
| Integration: RabbitMQ                                                                         | `packages/data-framework/tests/rabbitmq`                                                                                                                                    | `ci.yml#data`                          | running |
| Idempotency (no doubled orders)                                                               | `packages/data-framework/tests/flows/order-flow.spec.ts`                                                                                                                    | `ci.yml#data`                          | running |
| Concurrency (parallel orders, one stock)                                                      | `packages/data-framework/tests/flows/concurrency.spec.ts`                                                                                                                   | `ci.yml#data`                          | running |
| End to end (UI journeys)                                                                      | `packages/playwright-framework/tests/journeys`                                                                                                                              | `ci.yml#ui`                            | running |
| Cross-browser (three engines)                                                                 | `packages/playwright-framework/tests/smoke`                                                                                                                                 | `ci.yml#ui`, `ci.yml#branded`          | running |
| End to end (own web app, Keycloak)                                                            | `apps/web/tests/e2e/auth.spec.ts`                                                                                                                                           | `ci.yml#web`                           | running |
| Desktop app and browser extension                                                             | `packages/playwright-framework/tests/desktop`, `packages/playwright-framework/tests/extension`                                                                              | `ci.yml#desktop`                       | running |
| Mobile: native (emulator)                                                                     | `packages/mobile-framework/tests/android`                                                                                                                                   | `android.yml#android`                  | running |
| Mobile: framework (fake driver)                                                               | `packages/mobile-framework/tests/fake`                                                                                                                                      | `mobile-fake.yml#mobile-fake`          | running |
| Mobile: cloud devices                                                                         | `.github/workflows/cloud-grid.yml`                                                                                                                                          | `cloud-grid.yml#native`                | running |
| Page structure (ARIA snapshot)                                                                | `packages/playwright-framework/tests/locators/aria-snapshot.spec.ts`                                                                                                        | `ci.yml#ui`                            | running |
| Self-healing locators                                                                         | `packages/playwright-framework/tests/healing`                                                                                                                               | `ci.yml#ui`                            | running |
| Flaky-test detection (repeat changed)                                                         | `.github/workflows/ci.yml`                                                                                                                                                  | `ci.yml#changed-specs`                 | running |
| Generated project (installation)                                                              | `packages/templates`                                                                                                                                                        | `ci.yml#templates`                     | running |
| PDF report generation                                                                         | `packages/playwright-framework/tests/reporting/pdf-report.spec.ts`                                                                                                          | `ci.yml#ui`                            | running |
| AI agents: labelled evals                                                                     | `packages/ai-agents/tests/judge.test.ts`                                                                                                                                    | `jenkins:Jenkinsfile.agents-nightly`   | running |
| Service virtualisation (WireMock)                                                             | `packages/data-framework/tests/virtualisation/webhook-receiver.spec.ts`, `packages/data-framework/src/wiremock.ts`                                                          | `ci.yml#data`                          | running |
| Event-driven depth (ordering, poison, saga)                                                   | `packages/data-framework/tests/flows/event-ordering.spec.ts`, `packages/data-framework/tests/flows/order-flow.spec.ts`, `packages/data-framework/tests/http/limits.spec.ts` | `ci.yml#data`                          | running |
| Snapshot: Vitest (reports, CLI output)                                                        | `packages/cli/tests/snapshots.test.ts`, `packages/reporting-engine/tests/snapshots.test.ts`                                                                                 | `ci.yml#quality`                       | running |
| Snapshot: API responses, redacted                                                             | `packages/data-framework/tests/http/redacted-snapshots.spec.ts`, `packages/shared/src/redact.ts`                                                                            | `ci.yml#data`                          | running |
| Document and file comparison                                                                  | `packages/test-data-engine/src/documents.ts`, `packages/test-data-engine/tests/documents.test.ts`                                                                           | `ci.yml#quality`                       | running |
| Database: migrations, constraints, query plans                                                | `packages/data-framework/tests/postgres/migrations.spec.ts`, `packages/data-framework/tests/postgres/schema.spec.ts`                                                        | `ci.yml#data`                          | running |
| Test data management (synthetic, masking)                                                     | `packages/test-data-engine/src/masking.ts`, `packages/test-data-engine/tests/masking.test.ts`                                                                               | `ci.yml#quality`                       | running |

## Non-functional

| Type                                | Example                                                                                                      | CI                                                 | Status  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ------- |
| Accessibility (axe, keyboard)       | `apps/web/tests/e2e/a11y.spec.ts`                                                                            | `ci.yml#web`                                       | running |
| Accessibility (mobile)              | `packages/mobile-framework/tests/android/accessibility.spec.ts`                                              | `android.yml#android`                              | running |
| Visual comparison                   | `packages/playwright-framework/tests/visual`                                                                 | `ci.yml#visual`, `ci.yml#web-visual`               | running |
| UX checks                           | `apps/web/tests/e2e/ux.spec.ts`                                                                              | `ci.yml#web`                                       | running |
| Page quality (Lighthouse)           | `packages/playwright-framework/tests/audits/lighthouse.spec.ts`                                              | `ci.yml#lighthouse`                                | running |
| Browser performance (Web Vitals)    | `packages/playwright-framework/tests/performance`                                                            | `ci.yml#perf`, `performance.yml#browser`           | running |
| Load (k6 profiles)                  | `packages/load-tests/scripts/order-flow.js`                                                                  | `ci.yml#load`, `performance.yml#load`              | running |
| Load: same scenario in four tools   | `packages/load-tests/compare`                                                                                | `performance.yml#compare`                          | running |
| Load: browser (k6 browser, cluster) | `packages/load-tests/scripts`                                                                                | `performance.yml#browser-load`                     | running |
| Mobile under load                   | `packages/mobile-framework/tests/web/under-load.spec.ts`                                                     | on demand: `pnpm stack:up`, then the spec          | running |
| Security: DAST (ZAP, authenticated) | `scripts/zap.mjs`                                                                                            | `ci.yml#dast`                                      | running |
| Security: SAST                      | `.github/workflows/security.yml`                                                                             | `security.yml#codeql`, `security.yml#semgrep`      | running |
| Security: secrets in history        | `.github/workflows/security.yml`                                                                             | `security.yml#gitleaks`                            | running |
| Security: dependencies              | `scripts/osv.mjs`                                                                                            | `ci.yml#security`, `security.yml#dependency-check` | running |
| Security: web app headers and auth  | `apps/web/tests/e2e/security.spec.ts`                                                                        | `ci.yml#web`                                       | running |
| Security: TLS                       | `packages/data-framework/tests/http/tls.spec.ts`                                                             | `ci.yml#data`                                      | running |
| Security: mobile (MASVS, MobSF)     | `packages/mobile-framework/src/masvs.ts`                                                                     | `security.yml#masvs`                               | running |
| Rate limits and payload limits      | `packages/data-framework/tests/http/limits.spec.ts`                                                          | `ci.yml#data`                                      | running |
| Kubernetes: the suites in a cluster | `infrastructure/kubernetes`                                                                                  | `kubernetes.yml#cluster`                           | running |
| Resilience under faults (Toxiproxy) | `packages/data-framework/tests/faults/dependency-faults.spec.ts`, `packages/data-framework/src/toxiproxy.ts` | `ci.yml#data`                                      | running |
| Chaos                               | `packages/data-framework/tests/faults/dependency-faults.spec.ts`                                             | `ci.yml#data`                                      | running |
| Distributed tracing assertions      | `packages/data-framework/tests/observability/tracing.spec.ts`, `packages/data-framework/src/jaeger.ts`       | `ci.yml#data`                                      | running |
| Observability                       | `packages/data-framework/tests/observability/prometheus.spec.ts`                                             | `ci.yml#data`                                      | running |
| Synthetic monitoring                | `packages/playwright-framework/tests/synthetic/storefront-probe.spec.ts`                                     | `synthetic.yml#probe`                              | running |
| Backup, restore and failover        | `scripts/backup-restore.mjs`                                                                                 | `ci.yml#data`                                      | running |
| Upgrade keeps run history           | `packages/reporting-engine/tests/upgrade.test.ts`                                                            | `ci.yml#quality`                                   | running |

## Contract

| Type                                       | Example                                                                                                                                       | CI                                   | Status  |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------- |
| Consumer contracts (Pact, HTTP)            | `packages/contract-tests/tests/consumer/storefront.pact.test.ts`                                                                              | `ci.yml#contracts`                   | running |
| Message contracts (Pact, Kafka)            | `packages/contract-tests/tests/consumer/notifications.pact.test.ts`                                                                           | `ci.yml#contracts`                   | running |
| Provider verification                      | `packages/contract-tests/tests/provider/order-service.verify.test.ts`                                                                         | `ci.yml#contracts`                   | running |
| Pact Broker and can-i-deploy               | `packages/contract-tests/src/broker.ts`, `packages/contract-tests/src/broker-cli.ts`                                                          | `ci.yml#contracts`                   | running |
| Bi-directional (OpenAPI against the pacts) | `packages/contract-tests/tests/bidirectional/order-service.bidirectional.test.ts`, `packages/contract-tests/tests/unit/bidirectional.test.ts` | `ci.yml#contracts`, `ci.yml#quality` | running |
| AsyncAPI for the events                    | `apps/order-service/src/asyncapi.ts`, `apps/order-service/tests/asyncapi.test.ts`                                                             | `ci.yml#quality`, `ci.yml#contracts` | running |
| Breaking-change checks on pull requests    | `packages/contract-tests/src/openapi-diff.ts`, `packages/contract-tests/tests/unit/openapi-diff.test.ts`                                      | `ci.yml#contracts`, `ci.yml#quality` | running |

## Phase 9 additions

| Type                                               | Example                                                                                                                                                   | CI                                                                                                         | Status  |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------- |
| OWASP API Top 10                                   | `packages/data-framework/tests/http/owasp-api-top10.spec.ts`, `docs/security/owasp-api-top10.md`                                                          | `ci.yml#data`                                                                                              | running |
| Fuzzing and property-based                         | `packages/data-framework/tests/http/fuzz.spec.ts`, `packages/test-data-engine/src/properties.ts`, `packages/test-data-engine/tests/properties.test.ts`    | `ci.yml#data`, `ci.yml#quality`                                                                            | running |
| Configuration matrix                               | `.github/workflows/ci.yml`, `.github/workflows/playwright-canary.yml`                                                                                     | `ci.yml#ui`, `ci.yml#branded`, `ci.yml#data-kafka-4-2`, `ci.yml#templates`, `playwright-canary.yml#canary` | running |
| Time-based (clock, time zones, DST)                | `apps/web/tests/time.test.ts`                                                                                                                             | `ci.yml#quality`                                                                                           | running |
| Exploratory and monkey (seeded random walk)        | `packages/playwright-framework/tests/exploratory/monkey.spec.ts`, `packages/playwright-framework/src/components/monkey-targets.component.ts`              | `ci.yml#ui`                                                                                                | running |
| Compliance (no PII in logs, cards masked)          | `apps/order-service/src/log-redaction.ts`, `apps/order-service/tests/log-redaction.test.ts`, `packages/test-data-engine/tests/properties.test.ts`         | `ci.yml#quality`                                                                                           | running |
| Component tests per service                        | `apps/order-service/src/order-flow.ts`, `apps/order-service/tests/component`                                                                              | `ci.yml#quality`                                                                                           | running |
| Email (Mailpit)                                    | `apps/web/tests/e2e/email.spec.ts`, `apps/web/tests/e2e/mailpit.ts`                                                                                       | `ci.yml#web`                                                                                               | running |
| Scalability                                        | `scripts/k8s-scale.mjs`, `scripts/tests/k8s-scale.test.ts`                                                                                                | `kubernetes.yml#cluster`, `ci.yml#quality`                                                                 | running |
| Feature flags and A/B variants                     | `apps/web/src/lib/flags.ts`, `apps/web/tests/flags.test.ts`, `apps/web/tests/e2e/flags.spec.ts`                                                           | `ci.yml#quality`, `ci.yml#web`                                                                             | running |
| Exploratory AI crawler                             | `packages/ai-agents/src/explore/agent.ts`, `apps/web/tests/e2e/explore.spec.ts`                                                                           | `ci.yml#quality`, `ci.yml#web`                                                                             | running |
| Usability heuristics (judge, advisory)             | `packages/ai-agents/src/usability/agent.ts`, `apps/web/tests/e2e/usability.spec.ts`                                                                       | `ci.yml#quality`, `ci.yml#web`                                                                             | running |
| Retrieval (RAG): recall, citations, store contract | `packages/rag-engine/tests`, `packages/data-framework/tests/postgres/rag-store.spec.ts`, `apps/web/tests/docs.test.ts`, `apps/web/tests/e2e/chat.spec.ts` | `ci.yml#quality`, `ci.yml#data`, `ci.yml#web`                                                              | running |
| Payments: ISO 8583 and ISO 20022                   | `packages/payments/tests/iso8583.test.ts`, `packages/payments/tests/iso20022.test.ts`                                                                     | `ci.yml#quality`                                                                                           | running |

Retrieval is tested in two halves (guide [14](learning/14-rag-for-testers.md)). Finding the right
passage is deterministic, so CI scores 40 golden questions on keywords alone and fails under recall@5
0.75 (`pnpm rag:eval --embedder none`). Answering from it varies, so the citation check is unit-tested
with a scripted model, the "Ask the docs" panel runs end to end on a seeded index with the stub model,
and real-model answers are judged nightly on the laptop. The pgvector store runs the same contract as
SQLite in the data suite, against the stack's `rag-db`.

The configuration matrix is the set of jobs that run the same tests under different settings: three
browser engines (`ui`), real Chrome and Edge (`branded`), a second Kafka version (`data-kafka-4-2`),
each generated project kind (`templates`) and the next Playwright release (`playwright-canary`).

The component tests run the order service's whole order handling (a message on `orders.placed` in,
the stored decision and every event out) in one process, with in-memory stand-ins for Postgres,
MongoDB, Kafka and RabbitMQ that keep the rules the service relies on. The order service is the one
backend service today; each service added later gets a folder of its own beside it.

The e-mail spec has Keycloak send a real password e-mail over SMTP to Mailpit, a mail catcher in the
stack that delivers nothing onward. The spec reads the message from Mailpit's API, checks who it is
to and from and what it says in both parts, follows its one link to choose a new password, and signs
in to the app with it from a fresh browser.

Scalability runs on the Kubernetes stack, nightly: the same burst of orders against one order-service
replica, then three, then three that drop to one halfway through. Each phase's product has exactly
as much stock as there are orders, so a lost order stays pending and a doubled one leaves another
rejected. With three replicas each must handle a share of the work, and three must not be slower
than one. On the one-node kind cluster they share one machine and one Postgres, so that gate is "no
slowdown"; the measured ratio is kept in `.aiqa/k8s/scale-*.json`.

The web app reads feature flags from a JSON file (`AIQA_WEB_FLAGS`), and the overview's opening
line is its first A/B test. Every flag ships off. A person's variant comes from a hash of the flag
and their Keycloak subject, so it never changes between visits, and targets by e-mail come first.
Unit tests check the split over 10,000 people, that raising a rollout keeps everyone already in, and
that a broken file means every flag off. The browser spec checks that the viewer sees the control and
the targeted admin the new line, on every visit.

The exploratory crawler walks the web app as the viewer, and a model chooses each next press to
reach a screen nobody has seen. It never presses anything that signs out or changes data, whatever
the model says. The spec fails on an uncaught page error, a server error, an in-app link to "Not
found" or a screen without its heading. CI runs it against the stub model, a fixed policy behind the
same OpenAI-compatible endpoint, so the prompt and answer path is real. `EXPLORE_MODEL_URL` points it
at a real model. With no usable answer, a coverage rule chooses instead.

The usability check takes Nielsen's ten heuristics to every main screen, signed in as the viewer.
Rules check what can be checked for sure: the main navigation marks exactly one page as current,
each screen has one top-level heading and a tab title, no two screens share a title, and no link or
button is named something like "Click here". Any of those fails the test. A model then reviews each
screen's accessibility snapshot against all ten heuristics, and its findings are attached as advice
for a person to read; they never fail the run, because taste is not a test oracle. CI uses the stub
model, so the review's path is real; `USABILITY_MODEL_URL` points it at a real model.

Still planned, and why:

- **Payments:** kept for later by choice.
