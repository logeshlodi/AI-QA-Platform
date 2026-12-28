# Dependency guide

Every outside package named in a `package.json` of this repository. Each entry says what it is, why it
is here and what could replace it, who makes it and its licence, and gives a line of sample code. It
ends with notes on performance, security and enterprise use, and an interview question. `pnpm deps:guide` (`scripts/check-dependency-guide.mjs`)
fails when a package in any `package.json` has no entry here, or an entry names a package no
`package.json` uses, so this guide cannot fall behind.

How to read an entry:

- **Here**: the folders whose `package.json` lists it, and what it does there.
- **Instead**: the usual alternatives, and why this one was chosen when it matters.
- **Who**: the maker and the licence. Licences are checked by `pnpm security:licences`.
- **Popularity**: not written down, because it changes every week. Check the package's npm page
  (weekly downloads) and its repository (stars, last release, open issues) before you depend on it.
- **Notes**: performance, security and enterprise points worth knowing.
- **Ask**: an interview question the package invites.

Versions live in one place, the catalog in `pnpm-workspace.yaml` (ADR 0001); a `package.json` says
`"catalog:"`.

## Testing and browsers

### `@playwright/test`

- **Here**: every UI, API and data suite (`packages/playwright-framework`, `api-framework`,
  `data-framework`, `examples`, `apps/web` and others): the runner, fixtures, assertions and browsers.
- **Instead**: Cypress (in-browser, one tab), WebdriverIO, Selenium WebDriver. Chosen for parallel
  workers, auto-waiting, three engines, traces and fixtures (ADR 0002).
- **Who**: Microsoft, Apache-2.0.
- **Sample**: `await expect(page.getByRole('heading')).toHaveText('Products');`
- **Notes**: keep browsers in step with the version (the Playwright Docker image tag is checked in CI);
  traces can hold tokens and page data, so keep their retention short.
- **Ask**: How does Playwright's auto-waiting differ from an explicit wait?

### `playwright-bdd`

- **Here**: `packages/examples` (the BDD login style): Gherkin features run by Playwright's runner.
- **Instead**: Cucumber.js with its own runner; plain Playwright with `test.step`.
- **Who**: Vitaliy Potapov, MIT.
- **Sample**: `Given('I am on the login page', async ({ page }) => page.goto('/'));`
- **Notes**: features are compiled into `.features-gen/` before the run (git-ignored).
- **Ask**: When is BDD worth its extra layer, and when is it not?

### `vitest`, `@vitest/coverage-v8`, `allure-vitest`

- **Here**: unit tests in every package (`pnpm test:unit`), coverage with V8, and Allure results from
  unit tests.
- **Instead**: Jest, Node's built-in `node:test`, Mocha. Vitest runs TypeScript natively and is fast.
- **Who**: the Vitest team; Allure's `allure-vitest` by Qameta. MIT (Vitest), Apache-2.0 (Allure).
- **Sample**: `it('ranks the shared id first', () => expect(rrf([['a', 'b'], ['b']])[0]?.id).toBe('b'));`
- **Notes**: V8 coverage needs no instrumentation step; coverage says a line ran, not that it was checked
  (that is what mutation testing adds).
- **Ask**: Why does high coverage not mean good tests?

### `@stryker-mutator/core`, `@stryker-mutator/vitest-runner`

- **Here**: the root `package.json`: mutation testing of the healing engine, triage rules and RAG search
  (`stryker.config.mjs`, `pnpm test:mutation`).
- **Instead**: few JavaScript alternatives; mutation testing tools exist per language (PIT for Java).
- **Who**: the Stryker Mutator team, Apache-2.0.
- **Sample**: `pnpm test:mutation` then open `reports/mutation/mutation.html`.
- **Notes**: slow (runs the tests once per mutant), so it targets the code where a missed bug costs most.
- **Ask**: What is a surviving mutant, and what do you do about it?

### `@axe-core/playwright`

- **Here**: `apps/web` and `packages/playwright-framework`: WCAG checks on pages.
- **Instead**: Pa11y, Lighthouse's accessibility audit (fewer rules).
- **Who**: Deque Systems, MPL-2.0.
- **Sample**: `const { violations } = await new AxeBuilder({ page }).withTags(['wcag22aa']).analyze();`
- **Notes**: finds rule violations, not everything; keyboard and screen-reader checks are still needed.
- **Ask**: What can automated accessibility tools not find?

### `lighthouse`, `web-vitals`

- **Here**: `packages/playwright-framework`: Lighthouse audits (`tests/audits`) and Web Vitals in the
  browser (`src/perf`).
- **Instead**: WebPageTest, Sitespeed.io; the PerformanceObserver API by hand.
- **Who**: Google Chrome team, Apache-2.0.
- **Sample**: `onLCP((metric) => report(metric.value));`
- **Notes**: lab numbers vary with the machine and network; budget on trends, not single values.
- **Ask**: What does Largest Contentful Paint measure, and what usually makes it slow?

### `@pact-foundation/pact`

- **Here**: `packages/contract-tests`: consumer pacts (HTTP and Kafka messages) and provider verification.
- **Instead**: Spring Cloud Contract (JVM), schema-only checks with OpenAPI.
- **Who**: the Pact Foundation, MIT.
- **Sample**: `provider.addInteraction().given('a product exists').uponReceiving('a product read')…`
- **Notes**: a Pact Broker and `can-i-deploy` make contracts gate releases; native binaries are downloaded
  at install.
- **Ask**: Consumer-driven contracts: who writes them, and who verifies them?

### `@testcontainers/postgresql`

- **Here**: `apps/order-service`: one component test (`tests/component/order-flow.postgres.test.ts`) starts
  its own Postgres.
- **Instead**: the shared Docker Compose stack, which the data suites use (ADR 0005 explains why the
  stack is Compose and not Testcontainers).
- **Who**: the Testcontainers project, MIT.
- **Sample**: `const pg = await new PostgreSqlContainer('postgres:17-alpine').start();`
- **Notes**: each container costs seconds to start; good for a component test that owns its database.
- **Ask**: Testcontainers or a shared Compose stack: what does each trade off?

### `appium`, `appium-uiautomator2-driver`, `@appium/fake-driver`, `webdriverio`

- **Here**: `packages/mobile-framework`: the Android app through Appium and UiAutomator2, driven by
  WebdriverIO; the fake driver runs the framework in CI without an emulator.
- **Instead**: Espresso or XCUITest directly (native, per platform), Detox for React Native, Maestro.
- **Who**: the Appium project (OpenJS Foundation), Apache-2.0; WebdriverIO, MIT.
- **Sample**: `await driver.$('~login-button').click();`
- **Notes**: accessibility IDs first; emulators are slow to start, so keep a fake-driver suite for fast
  feedback (ADR 0019).
- **Ask**: Why test the mobile framework against a fake driver?

### `electron`, `@vscode/test-electron`, `@types/vscode`

- **Here**: `packages/playwright-framework` (a demo Electron app the desktop specs drive) and
  `apps/vscode-extension` (the extension's integration tests in a real VS Code).
- **Instead**: Tauri for desktop apps; for testing, Playwright's `_electron` API (used here).
- **Who**: the Electron project (OpenJS Foundation) and Microsoft, MIT.
- **Sample**: `const app = await _electron.launch({ args: ['main.js'] });`
- **Notes**: Electron downloads its own binary and needs a display on Linux (xvfb), so those specs run on
  request.
- **Ask**: How would you test a desktop app built with Electron?

## Language, build and running TypeScript

### `typescript`

- **Here**: everywhere: strict mode from `tsconfig.base.json`, `pnpm typecheck`.
- **Instead**: plain JavaScript with JSDoc types; Flow.
- **Who**: Microsoft, Apache-2.0.
- **Sample**: `type HealMode = 'off' | 'suggest' | 'runtime';`
- **Notes**: types disappear at run time, so outside data still needs zod.
- **Ask**: What does strict mode turn on, and why use it in tests?

### `tsx`

- **Here**: running TypeScript scripts and the CLI without a build step (`tsx packages/cli/src/bin.ts`).
- **Instead**: `ts-node`, Node's own type stripping, or compiling with `tsc` first.
- **Who**: Hiroki Osame (privatenumber), MIT.
- **Sample**: `tsx scripts/case-study/figures.ts`
- **Notes**: uses esbuild, so it does not type-check; `pnpm typecheck` does that.
- **Ask**: Why run TypeScript with tsx and still run `tsc --noEmit`?

### `tslib`

- **Here**: the root `package.json` only, pinned in the catalog. A Lighthouse dependency needs it and pnpm
  on Windows did not link it, so a root copy lets Node find it (the comment in `pnpm-workspace.yaml` says so).
- **Instead**: nothing; it is the runtime helper library TypeScript emits calls to.
- **Who**: Microsoft, 0BSD.
- **Sample**: none: nothing here imports it directly.
- **Notes**: an example of a dependency kept for another package's sake, with the reason written down.
- **Ask**: Why might you add a package nothing in your code imports?

### `@types/node`, `@types/pg`, `@types/ws`, `@types/pngjs`, `@types/react`, `@types/react-dom`

- **Here**: type definitions for Node and for libraries that ship JavaScript only.
- **Instead**: libraries that ship their own types (most modern ones do).
- **Who**: the DefinitelyTyped community, MIT.
- **Sample**: `import type { Pool } from 'pg';`
- **Notes**: keep `@types/node` at the Node version in `engines`.
- **Ask**: Where do the types for a JavaScript-only library come from?

### `vite`, `@vitejs/plugin-react`

- **Here**: `packages/dashboard`: building and serving the React component gallery for its component tests.
- **Instead**: webpack, esbuild directly, Parcel.
- **Who**: the Vite team, MIT.
- **Sample**: `export default defineConfig({ plugins: [react()] });`
- **Notes**: Vitest is built on Vite, so they share configuration.
- **Ask**: What does a dev server like Vite do that a plain build does not?

### `astro`, `@astrojs/starlight`, `mermaid`

- **Here**: `apps/documentation`: the documentation site, with Mermaid diagrams.
- **Instead**: Docusaurus, MkDocs, VitePress.
- **Who**: the Astro team, MIT; Mermaid (mermaid-js), MIT.
- **Sample**: a Markdown code block marked `mermaid` becomes a diagram.
- **Notes**: the site's build checks every internal link.
- **Ask**: How would you keep documentation from going out of date?

### `next`, `react`, `react-dom`

- **Here**: `apps/web`: the dashboard, chat and admin web app (ADR 0015); `react` also in `packages/dashboard`.
- **Instead**: Remix, Vite with React Router, SvelteKit.
- **Who**: Vercel (Next.js), Meta and the React team (React), MIT.
- **Sample**: `export default async function Page() { return <RunsTable runs={await listRuns()} />; }`
- **Notes**: server components keep secrets on the server; test pages with Playwright and components per story.
- **Ask**: What is different about testing a server-rendered page?

## Code quality and the commit flow

### `eslint`, `typescript-eslint`, `eslint-plugin-playwright`, `eslint-plugin-react-hooks`

- **Here**: the root `package.json` (`pnpm lint`): TypeScript rules, Playwright rules such as
  `missing-playwright-await`, React hook rules, and restricted imports between layers.
- **Instead**: Biome, oxlint (faster, fewer rules).
- **Who**: the ESLint team and plugin authors, MIT.
- **Sample**: `export default tseslint.config(...tseslint.configs.recommended, playwright.configs['flat/recommended']);`
- **Notes**: lint enforces rules a review would otherwise have to catch, such as "shared never imports Playwright".
- **Ask**: Which lint rule would catch a test that passes because of a missing `await`?

### `prettier`

- **Here**: formatting every file (`pnpm format`); CI runs `prettier --check .`.
- **Instead**: Biome's formatter, dprint.
- **Who**: the Prettier team, MIT.
- **Sample**: `pnpm exec prettier --write docs/learning`
- **Notes**: no formatting arguments in review.
- **Ask**: Why separate formatting (Prettier) from linting (ESLint)?

### `husky`, `lint-staged`, `@commitlint/cli`, `@commitlint/config-conventional`

- **Here**: the root `package.json`: Git hooks that format and lint the staged files and check the commit
  message is conventional (`feat(scope): …`).
- **Instead**: lefthook, simple-git-hooks, pre-commit (Python).
- **Who**: typicode (Husky), the lint-staged maintainers, the commitlint team; MIT.
- **Sample**: `feat(learning): the docker course, two chapters`
- **Notes**: hooks run on the developer's machine; CI runs the same checks, so `--no-verify` cannot sneak
  a change past (and is forbidden here).
- **Ask**: What does a conventional commit message give a team?

### `@changesets/cli`

- **Here**: the root `package.json`: version bumps and changelogs for the published packages
  (`pnpm changeset`, `docs/releasing.md`).
- **Instead**: semantic-release, release-please.
- **Who**: the Changesets team, MIT.
- **Sample**: `pnpm changeset` then describe the change.
- **Notes**: works with a monorepo: each package versions separately.
- **Ask**: How do you version packages in a monorepo?

### `pnpm`

- **Here**: the root `package.json` pins the version; workspaces and the catalog (ADR 0001).
- **Instead**: npm, Yarn, Bun.
- **Who**: the pnpm team, MIT.
- **Sample**: `pnpm --filter @aiqa/playwright-framework test`
- **Notes**: a content-addressed store saves disk and stops packages using dependencies they did not declare.
- **Ask**: What does `--frozen-lockfile` protect against?

### `cross-env`

- **Here**: `package.json` scripts that set variables the same way on Windows and Linux
  (`cross-env AIQA_HISTORY=api playwright test`).
- **Instead**: Node's `--env-file`, shell-specific scripts.
- **Who**: Kent C. Dodds and maintainers, MIT.
- **Sample**: `cross-env PW_PERF=1 playwright test --project=perf`
- **Notes**: needed because the repository runs on Windows laptops and Linux CI.
- **Ask**: Why does `VAR=1 command` fail in Windows cmd?

### `commander`

- **Here**: `packages/cli`: the `aiqa` command-line tool, its commands and options.
- **Instead**: yargs, oclif, Node's `util.parseArgs`.
- **Who**: TJ Holowaychuk and maintainers, MIT.
- **Sample**: `program.command('quiz').addOption(new Option('--topic <topic>').choices(TOPICS));`
- **Notes**: choices from `as const` lists keep options and types in step.
- **Ask**: How would you test a command-line tool?

### `yaml`

- **Here**: the root and `packages/test-data-engine`: reading and writing YAML (test data files, templates).
- **Instead**: js-yaml.
- **Who**: Eemeli Aro, ISC.
- **Sample**: `const data = parse(fs.readFileSync('users.yaml', 'utf8'));`
- **Notes**: validate what you parse with zod, as with any outside data.
- **Ask**: Why is YAML parsing a security concern in some libraries?

### `@bufbuild/buf`

- **Here**: `packages/contract-tests`: breaking-change checks on the gRPC proto files (`proto-breaking`).
- **Instead**: protolint, comparing generated code by hand.
- **Who**: Buf Technologies, Apache-2.0.
- **Sample**: `buf breaking --against '.git#branch=main'`
- **Notes**: a binary downloaded by the package.
- **Ask**: What counts as a breaking change in a protobuf message?

## Data, validation and messaging

### `zod`

- **Here**: every boundary: environment (`packages/shared/src/env.ts`), API responses, files, model output.
- **Instead**: Valibot, ArkType, io-ts, Ajv with JSON Schema.
- **Who**: Colin McDonnell, MIT.
- **Sample**: `const booking = bookingSchema.parse(await response.json());`
- **Notes**: one schema gives the check and the type (`z.infer`).
- **Ask**: Why validate an API response in a test at all?

### `ajv`, `ajv-formats`, `@seriousme/openapi-schema-validator`

- **Here**: JSON Schema and OpenAPI checks: `packages/data-framework` (responses against the OpenAPI
  document), `contract-tests`, `ai-agents`, and `apps/order-service` (its own OpenAPI is valid).
- **Instead**: zod for hand-written schemas; Spectral for OpenAPI linting.
- **Who**: the Ajv team, MIT; Hans Klunder (openapi-schema-validator), MIT.
- **Sample**: `const valid = ajv.compile(schema)(body);`
- **Notes**: used where a JSON Schema already exists (OpenAPI), so it is not written twice.
- **Ask**: zod or JSON Schema: when would you choose each?

### `@faker-js/faker`

- **Here**: `packages/test-data-engine`: realistic fake test data from a seed.
- **Instead**: Chance.js, hand-written builders.
- **Who**: the Faker community, MIT.
- **Sample**: `faker.seed(seed); const name = faker.person.fullName();`
- **Notes**: seeding makes failures replayable (`AIQA_SEED`); never real personal data.
- **Ask**: Why seed a random data generator in tests?

### `pg`, `mongodb`

- **Here**: Postgres and MongoDB clients: the order service, the data suites, the RAG pgvector store.
- **Instead**: Prisma or Drizzle (ORMs), Mongoose.
- **Who**: Brian Carlson (pg), MIT; MongoDB Inc., Apache-2.0.
- **Sample**: `await pool.query('SELECT stock FROM products WHERE sku = $1', [sku]);`
- **Notes**: parameterised queries only (no string building); test data cleaned per test.
- **Ask**: How do you keep database tests independent of each other?

### `@platformatic/kafka`, `amqplib`

- **Here**: Kafka (ADR 0007) and RabbitMQ clients: the order service and the data suites.
- **Instead**: KafkaJS (no longer maintained), node-rdkafka; for RabbitMQ, rascal.
- **Who**: Platformatic, Apache-2.0; the amqp-node maintainers, MIT.
- **Sample**: `await producer.send({ messages: [{ topic: 'orders.placed', value: JSON.stringify(order) }] });`
- **Notes**: test ordering, duplicates and poison messages, not only the happy path.
- **Ask**: How would you test that a consumer handles the same message twice?

### `graphql`, `graphql-ws`, `ws`

- **Here**: the order service's GraphQL API with subscriptions over WebSockets, and the data suites
  that test it.
- **Instead**: Apollo Server, Mercurius; Socket.IO for WebSockets.
- **Who**: the GraphQL Foundation, Denis Badurina (graphql-ws), the ws maintainers; MIT.
- **Sample**: `client.subscribe({ query: 'subscription { orderStatus(id: 1) { status } }' }, sink);`
- **Notes**: limit query depth (tested in `graphql/depth.spec.ts`) so one request cannot overload the server.
- **Ask**: What is special about testing a subscription?

### `@grpc/grpc-js`, `@grpc/proto-loader`

- **Here**: the order service's gRPC API and the gRPC specs (`packages/data-framework/tests/grpc`).
- **Instead**: Connect (connectrpc), generated clients with ts-proto.
- **Who**: the gRPC project (CNCF), Apache-2.0.
- **Sample**: `const client = new orders.OrderService('localhost:50051', credentials.createInsecure());`
- **Notes**: insecure credentials only on local stacks.
- **Ask**: REST or gRPC: what changes in how you test them?

### `fast-xml-parser`, `xmllint-wasm`

- **Here**: XML parsing (SOAP responses, mobile UI trees, documents, ISO 20022 messages) and schema
  validation of ISO 20022 XML against XSD files (`packages/payments`).
- **Instead**: xml2js, libxmljs (native).
- **Who**: Amit Gupta (NaturalIntelligence), MIT; noppa (xmllint-wasm), MIT.
- **Sample**: `const doc = new XMLParser().parse(body);`
- **Notes**: turn off entity expansion for untrusted XML (XXE attacks); WebAssembly avoids a native build.
- **Ask**: What is an XXE attack?

### `exceljs`, `mammoth`, `jszip`, `pdf-lib`, `pdfjs-dist`, `@napi-rs/canvas`, `pixelmatch`, `pngjs`

- **Here**: `packages/doc-compare` and `apps/web`: reading, writing and comparing Excel, Word, ZIP, PDF and
  image files; pdf.js draws pages on `@napi-rs/canvas`, and pixelmatch compares the images.
- **Instead**: SheetJS, docx, pdf-parse, Sharp, resemble.js.
- **Who**: various maintainers; MIT, BSD-2-Clause (mammoth), Apache-2.0 (pdf.js), ISC (pixelmatch).
  JSZip is offered under MIT or GPL-3.0; this repository uses it under MIT.
- **Sample**: `const diff = pixelmatch(a.data, b.data, out.data, width, height, { threshold: 0.1 });`
- **Notes**: file parsers handle untrusted input; keep them updated. `@napi-rs/canvas` is a native
  binary, prebuilt for each platform.
- **Ask**: How would you test that a downloaded report matches the expected one?

## Security, identity and integrations

### `jose`, `openid-client`, `@node-saml/node-saml`

- **Here**: tokens and sign-in: JWT signing and checks (order service, data suites, examples), OpenID
  Connect sign-in in the web app, and SAML sign-in.
- **Instead**: jsonwebtoken, Passport strategies, a hosted identity SDK.
- **Who**: Filip Skokan (jose, openid-client), MIT; the node-saml maintainers, MIT.
- **Sample**: `const { payload } = await jwtVerify(token, jwks, { issuer, audience });`
- **Notes**: always check issuer, audience and expiry; never trust a token's claims without verifying it.
- **Ask**: What must a service check before trusting a JWT?

### `nodemailer`

- **Here**: `packages/integrations` and `apps/web`: sending notification e-mails (caught by Mailpit locally).
- **Instead**: a provider's SDK (SendGrid, SES).
- **Who**: Andris Reinman, MIT-0.
- **Sample**: `await transport.sendMail({ to, subject: 'Run failed', text });`
- **Notes**: integrations run dry first and send only to hosts from settings (ADR 0022).
- **Ask**: How do you test code that sends e-mail without sending real e-mail?

### `@napi-rs/keyring`

- **Here**: `packages/cli`: stores the Jira sign-in in the operating system's credential store
  (`jira-login`), not in a file.
- **Instead**: keytar (archived), environment variables.
- **Who**: LongYinan (Brooooooklyn), MIT.
- **Sample**: `new Entry('aiqa', 'jira').setPassword(token);`
- **Notes**: a native binary per platform; a secret never written to disk in plain text.
- **Ask**: Where should a command-line tool keep a user's token?

## Observability and reports

### `@opentelemetry/api`, `@opentelemetry/context-async-hooks`, `@opentelemetry/core`, `@opentelemetry/exporter-prometheus`, `@opentelemetry/exporter-trace-otlp-http`, `@opentelemetry/instrumentation`, `@opentelemetry/instrumentation-http`, `@opentelemetry/instrumentation-pg`, `@opentelemetry/resources`, `@opentelemetry/sdk-metrics`, `@opentelemetry/sdk-trace`, `@opentelemetry/semantic-conventions`

- **Here**: `apps/order-service`: metrics in Prometheus format and traces over OTLP to Jaeger or Tempo,
  with HTTP and Postgres instrumented, and MongoDB traced from the driver's command events
  (`src/tracing.ts`, `src/metrics.ts`).
- **Instead**: vendor agents (Datadog, New Relic), prom-client for metrics only.
- **Who**: the OpenTelemetry project (CNCF), Apache-2.0.
- **Sample**: `meter.createCounter('orders_processed', { description: 'Orders handled, by outcome' });`
- **Notes**: one standard for every backend; import the tracing module first so instrumentations patch
  libraries before they load.
- **Ask**: What is a span, and how does trace context cross a Kafka hop?

### `pino`

- **Here**: `packages/shared`: `getLogger()`, a structured JSON logger at `LOG_LEVEL`. Nothing calls it yet;
  the order service writes its own JSON lines.
- **Instead**: Winston, Bunyan, `console` with JSON.
- **Who**: the Pino team, MIT.
- **Sample**: `getLogger('healer').info({ locatorKey }, 'healed');`
- **Notes**: among the fastest Node loggers; redact fields with its `redact` option.
- **Ask**: Why log JSON rather than sentences?

### `allure`, `allure-playwright`

- **Here**: the root and `packages/playwright-framework`: Allure results from every suite and the Allure
  command-line tool that builds the report (`pnpm report:allure`).
- **Instead**: ReportPortal, Playwright's HTML report alone.
- **Who**: Qameta Software, Apache-2.0.
- **Sample**: `['allure-playwright', { resultsDir: 'allure-results' }]` in the reporter list.
- **Notes**: categories group failures (product bug, test bug, environment); attachments carry logs.
- **Ask**: What does Allure add over Playwright's HTML report?

## AI

### `ai`, `@ai-sdk/openai-compatible`, `ai-sdk-ollama`

- **Here**: `packages/ai-agents`: the agent runtime on Vercel's AI SDK (`generateText` with tools and an
  output schema), with Ollama and OpenAI-compatible hosted providers (ADR 0014, ADR 0023).
- **Instead**: LangChain.js, provider SDKs directly, LlamaIndex.TS.
- **Who**: Vercel (AI SDK), Apache-2.0; Jag Reehal (ai-sdk-ollama), MIT.
- **Sample**: `const { output } = await generateText({ model, tools, output: Output.object({ schema }) });`
- **Notes**: the runtime, not the model, enforces budgets, approval for writes and guardrails.
- **Ask**: How do you stop an agent calling a write tool it should not?

### `@langchain/core`, `@langchain/langgraph`

- **Here**: `packages/langgraph-compare` only: the same failure-to-bug workflow built in LangGraph, to compare
  with this repository's own runtime (`pnpm agents:compare`).
- **Instead**: the repository's own runtime (used everywhere else), CrewAI, AutoGen.
- **Who**: LangChain Inc., MIT.
- **Sample**: `const graph = new StateGraph(State).addNode('triage', triage).addEdge(START, 'triage');`
- **Notes**: kept in one package so the comparison does not spread LangChain through the code base.
- **Ask**: When would a graph framework be worth adopting over a small runtime of your own?

### `@modelcontextprotocol/server`, `@modelcontextprotocol/client`, `@playwright/mcp`

- **Here**: `packages/mcp-server` (the `aiqa` MCP server's tools), the web app's chat client
  (ADR 0016), and Playwright's own MCP server for browser control.
- **Instead**: a REST API per tool, provider-specific function-calling formats.
- **Who**: Anthropic and the MCP project, Apache-2.0; Microsoft (Playwright MCP), Apache-2.0.
- **Sample**: `server.registerTool('list_runs', { description, inputSchema }, handler);`
- **Notes**: every tool validates its input with zod; write actions need approval.
- **Ask**: What does MCP standardise, and what does it leave to you?

### `@huggingface/transformers`

- **Here**: `packages/rag-engine`: the optional cross-encoder reranker, run locally (`src/rerank.ts`).
- **Instead**: a hosted reranking API, onnxruntime directly.
- **Who**: Hugging Face, Apache-2.0.
- **Sample**: `const scores = await reranker.score(query, passages);`
- **Notes**: off by default; kept on only where `rag:eval` shows a gain. Models download on first use.
- **Ask**: What does a reranker do that hybrid search does not?

## Named in the plan, not used here

### Winston

A popular Node logger with levels and transports. This repository uses `pino` in `@aiqa/shared`, and the
order service writes its own JSON lines. Winston is taught in the
reporting and observability course (see the [course list](learning/courses/README.md)) for teams that
use it.

### dotenv

Loads a `.env` file into `process.env`. This repository uses Node's own `process.loadEnvFile`
(`loadEnvFileIfPresent` in `packages/shared/src/env-file.ts`), so no package is needed; `.env.example`
lists every variable with a fake value.

### k6

Not an npm package: a load-testing binary by Grafana Labs (AGPL-3.0) that runs JavaScript scripts. It
runs from the `grafana/k6` Docker image (`infrastructure/docker/k6`, the Kubernetes chart), with scripts in
`packages/load-tests`. See [load testing](load-testing.md).

## See also

- `pnpm security:licences`, which checks every installed package's licence.
- [The pnpm catalog](../pnpm-workspace.yaml), where every version is set.
