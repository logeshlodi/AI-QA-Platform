# Features and their stability

Every feature of the platform carries one label. The release notes link here, and a unit test
(`scripts/tests/features.test.ts`) fails when a workspace package is missing from the table or a label
is not one of the three.

- **stable**: used in every CI run on all three systems; behaviour changes only with a changeset and,
  when it breaks something, a major version.
- **beta**: works and is tested, but runs in fewer places (one CI system, or by hand) or its interface
  may still change in a minor version.
- **experimental**: depends on a language model's answers; measured by evals every night, never
  trusted without a person's review, and free to change in any release.

| Feature                                                                                                                                                                          | Package                               | Stability    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------ |
| UI suite: page objects, fixtures, cross-browser and mobile-viewport projects                                                                                                     | `@aiqa/playwright-framework`          | stable       |
| Visual comparison and accessibility (axe) checks                                                                                                                                 | `@aiqa/playwright-framework`          | stable       |
| Browser performance: Web Vitals, page weight, memory, Lighthouse                                                                                                                 | `@aiqa/playwright-framework`          | stable       |
| API suite: REST, GraphQL, SOAP clients with zod-checked responses                                                                                                                | `@aiqa/api-framework`                 | stable       |
| Data and messaging suites: Postgres, MongoDB, Kafka, RabbitMQ                                                                                                                    | `@aiqa/data-framework`                | stable       |
| Order service (the system under test for data, contract and load suites)                                                                                                         | `@aiqa/order-service`                 | stable       |
| Consumer-driven contracts (Pact, HTTP and Kafka)                                                                                                                                 | `@aiqa/contract-tests`                | stable       |
| k6 load tests (smoke, load, stress profiles)                                                                                                                                     | `@aiqa/load-tests`                    | stable       |
| Test data: seeded builders and generators                                                                                                                                        | `@aiqa/test-data-engine`              | stable       |
| Payments messages: ISO 8583 build, parse and field checks; ISO 20022 pain.001 and pacs.008 checked against the official XSDs                                                     | `@aiqa/payments`                      | beta         |
| Document comparison with baselines: PDF (text, pages as pictures, metadata, fonts, tags), Excel and CSV cell by cell, Word, JSON and XML, images; Vitest and Playwright matchers | `@aiqa/doc-compare`                   | beta         |
| Shared configuration, targets, logging, correlation ids, flaky quarantine                                                                                                        | `@aiqa/shared`                        | stable       |
| Custom matchers: toast, table row, download, API schema, axe                                                                                                                     | `@aiqa/expect`                        | beta         |
| UX checks: layout, touch targets, reflow, zoom, text spacing, keyboard, pseudo-locale, RTL                                                                                       | `@aiqa/ux`                            | beta         |
| UX scorecard: every ux check by surface and area, in Allure and on the KPIs page                                                                                                 | `@aiqa/reporting-engine`              | beta         |
| Four-eyes approval: a viewer's chat change decided by a different admin                                                                                                          | `@aiqa/web`                           | beta         |
| Trace analysis in triage: the failing action, console errors and failed requests from trace.zip                                                                                  | `@aiqa/ai-agents`                     | beta         |
| Run history, flaky detection, KPIs, Allure report of every suite, report hub                                                                                                     | `@aiqa/reporting-engine`              | stable       |
| Rule-based self-healing with an audit of every heal                                                                                                                              | `@aiqa/self-healing-engine`           | stable       |
| Failure analysis rules (triage categories)                                                                                                                                       | `@aiqa/ai-engine`                     | stable       |
| `aiqa` command line: history, data, quarantine, test selection, generators                                                                                                       | `@aiqa/cli`                           | stable       |
| Starter projects (`aiqa new project`)                                                                                                                                            | `@aiqa/templates`                     | stable       |
| Security scans: CodeQL, Semgrep, gitleaks, ZAP, OSV, licences, SonarCloud                                                                                                        | `.github/workflows/`                  | stable       |
| Docs site and learning path                                                                                                                                                      | `@aiqa/documentation`                 | stable       |
| Break-it labs                                                                                                                                                                    | `@aiqa/examples`                      | stable       |
| Interview question bank                                                                                                                                                          | `@aiqa/interview-learning`            | stable       |
| AI kit for Copilot, Claude Code and Codex (skills, prompts, agents, evals)                                                                                                       | `ai-kit/`                             | beta         |
| Android suite through Appium                                                                                                                                                     | `@aiqa/mobile-framework`              | beta         |
| Kubernetes stack (Helm chart, kind) with Loki and Tempo tracing                                                                                                                  | `infrastructure/kubernetes/`          | beta         |
| Web app: dashboard, KPIs, chat with approvals, admin                                                                                                                             | `@aiqa/web`                           | beta         |
| Dashboard components and their component tests                                                                                                                                   | `@aiqa/dashboard`                     | beta         |
| MCP server (run history, flaky tests, triage, knowledge search as tools)                                                                                                         | `@aiqa/mcp-server`                    | beta         |
| Agents' rule-first decisions (triage, test selection, flaky hunter)                                                                                                              | `@aiqa/ai-agents`                     | beta         |
| Model-written tests, plans, summaries and reviews; the judge model                                                                                                               | `@aiqa/ai-agents`                     | experimental |
| The model tie-breaker in self-healing                                                                                                                                            | `@aiqa/self-healing-engine`           | experimental |
| Kit evals answered by a local model (`aiqa agents eval kit`)                                                                                                                     | `@aiqa/ai-agents`                     | experimental |
| Local index of docs, code and run history (`aiqa rag index`, `search`, `ask`, `eval`), hybrid search with cited answers, SQLite or pgvector store                                | `@aiqa/rag-engine`                    | beta         |
| "Ask the docs" on the web app's chat page: cited answers from the knowledge index, sources linked, untrusted ones optional                                                       | `@aiqa/web`, `@aiqa/rag-engine`       | beta         |
| Agents search the knowledge index (`retrieve` tool in Triage, Generator, Planner, Healing review; `agents eval --ab`)                                                            | `@aiqa/ai-agents`, `@aiqa/rag-engine` | experimental |
