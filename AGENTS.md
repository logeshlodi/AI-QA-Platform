<!-- Generated from ai-kit/instructions by pnpm ai-kit:sync. Edit the source, not this file. -->

# AI-QA-Platform: instructions for coding assistants

A Playwright + TypeScript monorepo (pnpm workspaces) for UI, API, data, mobile, contract, load and
AI-assisted testing, with its own demo services (`apps/order-service`, `apps/web`). It is also a
learning project: code is read by beginners, so it must be plain and explained.

## How to work here

- Read before writing: find the nearest existing example of what you are adding and follow it.
  `CONTRIBUTING.md` (coding standards, how to extend) and `docs/architecture.md` are the references.
- Make the smallest change that does the job. Do not reformat, rename or "tidy" code you were not asked
  to touch.
- After a change, run the narrowest check that proves it: `pnpm test:unit -- <path>`, `pnpm lint`,
  `pnpm typecheck`, or the one spec you changed (`pnpm --filter <pkg> exec playwright test <file>`).
- Say what you ran and what it printed. Never claim a test passes without running it.
- The person commits and pushes. Do not run `git push`, do not rewrite history, do not use `--no-verify`.

## Mandatory

- TypeScript strict mode; zod at every boundary where data comes from outside (env, files, HTTP, model output).
- Specs import `test` and `expect` from the package's `src/fixtures`, never from `@playwright/test`.
- Locators live in page objects, screen objects or components, with `.describe()`; specs call them.
- Every test asserts something a user would see, and runs alone, in any order, in parallel.
- Secrets come from environment variables; `.env.example` lists them with fake values.
- Comments explain why, in full sentences; names say what.

## Forbidden

- `waitForTimeout`, `sleep`, `setTimeout` in tests; `if (await x.isVisible())` branches.
- XPath in a suite; `force: true` without a comment saying why.
- `test.describe.serial` / `mode: 'serial'` (use a test lock for a shared resource).
- Load or security tests against any site but our own order service and web app.
- Real tokens, passwords or personal data in code, fixtures, logs or examples.
- Adding a dependency without saying why and checking its licence (`pnpm security:licences`).

## When something breaks a rule

Error messages, review findings and lint messages follow one template so they can be acted on without
asking: **what** (the identifier or file:line), **rule** (which one), **consequence** (what goes wrong
if it stays), **fix** (the change to make). Example:
`apps/web/tests/e2e/cart.spec.ts:42 — waitForTimeout(2000) breaks "Waiting": the test is slow when the
page is fast and flaky when it is slow. Wait for the response: page.waitForResponse('**/api/cart').`

# Rules by file type

GitHub Copilot applies these per path; other assistants read them here.

## API clients and HTTP code

Applies to `packages/{api-framework,contract-tests,ai-agents}/src/**/*.ts`.

### Mandatory

- One client class per service (`src/clients/<service>.client.ts`), built on Playwright's
  `APIRequestContext`, with one method per operation named for it (`createBooking`, `getOrder`).
- Validate every response body with a zod schema before returning it; return typed data, not `any`.
- Base URL, credentials and timeouts from config/env; never literals.
- Errors say the operation, the status and the body's first lines: `createBooking → 400: {…}`.
- Contract tests describe the consumer's expectations (Pact) and are verified against the provider.

### Forbidden

- Assertions inside clients (specs assert); retrying non-idempotent calls (POST) blindly.
- Logging tokens, cookies or full request bodies with personal data.
- Calling a public demo API in a loop or under load.

### Error-message template

`<Client>.<method> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`

## Code style

Applies to `**/*.{ts,tsx,mjs,js}`.

### Mandatory

- Prettier formats, ESLint lints (`pnpm format`, `pnpm lint`); the commit hook runs both.
- Strict TypeScript; prefer `unknown` plus a zod parse over `any`; exported functions have explicit
  return types when they are part of a package's API.
- Small pure functions with a unit test in the package's `tests/` (Vitest) for any logic with branches.
- Comments say why, in sentences; a file starts with a comment saying what it is for.
- Node scripts are ES modules (`.mjs`) and run on the Node version in `engines`.

### Forbidden

- `any` without a comment saying why; `// @ts-ignore` (use `@ts-expect-error` with a reason).
- `console.log` left in library code (use the package logger); empty `catch {}` without a comment.
- New dependencies for what a few lines can do; default exports in packages.

### Error-message template

`<identifier> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`

## k6 load scripts

Applies to `packages/load-tests/**/*.{ts,js}`.

### Mandatory

- Target only our own services (`apps/order-service`, `apps/web`) through the configured base URL.
- Every script declares `thresholds` (p95 latency, error rate) so a run passes or fails on its own.
- Name the scenario's shape (smoke, load, stress, spike, soak) and its arrival rate or VUs in options.
- Use `check()` for each response and tag requests by endpoint so results group by operation.
- Test data comes from a generator or SharedArray, not from the response of a previous iteration's
  shared state.

### Forbidden

- Any public demo site, third-party API or production URL as a target.
- Unbounded loops or `sleep(0)` hammering; scenarios without a duration or iteration cap.
- Credentials in the script; reading `.env` directly.

### Error-message template

`<script> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`

## Mobile (Appium / WebdriverIO)

Applies to `packages/mobile-framework/**/*.ts`.

### Mandatory

- Screen objects in `src/screens/`; specs call their named elements and actions.
- Locators: accessibility ID (`~id`) first, then resource ID, then `UiSelector`.
- Wait with `waitForDisplayed` / `waitUntil` on a named condition, with a message saying what was awaited.
- Specs run against the fake driver (`pnpm test:mobile:fake`) and the emulator; keep both green.
- Capabilities come from config; the app path from env.

### Forbidden

- XPath without a comment saying why nothing else works (a toast has no ID, for example).
- `driver.pause()` or other fixed waits; raw `driver.$()` in specs.
- Device-specific coordinates for taps when an element can be found.

### Error-message template

`<Screen>.<member> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`

## Page objects, components, flows and screen objects

Applies to `**/src/{pages,components,flows,screens}/**/*.ts`.

### Mandatory

- A page object extends `BasePage` (web) or the screen base (mobile) and lives in `src/pages/<site>/`
  or `src/screens/`; register it as a fixture.
- Expose locators as readonly properties with `.describe('<what the user sees>')`, and user actions
  as methods named for the user's intent (`addToCart(item)`, not `clickButton3()`).
- Locator order: `getByRole` with a name, `getByLabel`, `getByPlaceholder`, `getByText`, `getByTestId`;
  CSS only when nothing user-facing identifies the element.
- Mobile: accessibility ID (`~id`), then resource ID, then UiSelector; XPath only with a comment why.
- Flows compose page objects into a journey; components hold a repeated part of a page.

### Forbidden

- Assertions about business outcomes (keep those in specs); "the page has loaded" is the exception.
- Fixed waits; returning raw `ElementHandle`s; swallowing errors with empty `catch`.
- Test data or credentials inside a page object.

### Error-message template

`<class>.<member> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`

## Playwright specs

Applies to `**/*.spec.ts`.

### Mandatory

- Import `test` and `expect` from the package's `src/fixtures`; get page objects from fixtures.
- Title says what the user gets: `a locked-out user is refused with a reason`.
- One behaviour per test; `test.step` names the parts of a longer journey.
- Web-first assertions (`await expect(locator).toHaveText(...)`); wait for named conditions
  (`waitForResponse`, `toHaveURL`, `expect.poll`).
- `test.use({ targetName })` names the demo site; a site that is down skips, not fails.
- Data per test, from a seed (`AIQA_SEED` replays a failure); clean up in the fixture.
- Tags (`@smoke`, `@regression`, `@a11y` …) in the title or `tag` option, from the tag list in the docs.

### Forbidden

- `page.locator('//…')` or `xpath=`; raw selectors when a page object has the element.
- `waitForTimeout`, sleeps, `isVisible()` in `if`, assertions inside `if`.
- `test.only`, `describe.serial`, depending on another test's data or order.
- Literal passwords or tokens (use the fixtures' users and `process.env`).

### Error-message template

`<file>:<line> — <what> breaks "<rule>": <consequence>. <fix>.`

# Skills

Each skill is a folder under `.codex/skills/`, `.claude/skills/` and `.github/skills/` (the same
content), with a SKILL.md to follow and a skill-card.yaml saying what it needs and gives.

- **a11y-audit**: Audit a page or flow for WCAG 2.2 AA with axe-core and keyboard and screen-reader checks, and turn findings into actionable issues and tests.
- **api-contract-review**: Review changes to API schemas, OpenAPI paths, zod contracts, clients and Pact files for breaking changes, missing validation and consumer impact.
- **brainstorming**: Explore a feature, story or change before planning: risks, edge cases, failure paths, users, data, environments and the questions nobody has asked yet.
- **dependency-upgrade**: Upgrade a dependency safely in the pnpm catalog: read the changelog, find breaking changes that touch this repo, update, run the affected checks, and write the migration note.
- **design-review**: Review the structure of a change: responsibilities, coupling, layering (spec, flow, page object, client), duplication, error handling and testability, against the architecture docs.
- **diff-hygiene-review**: Check any diff for things that should not be committed: debug leftovers, secrets, focused tests, commented-out code, unrelated changes, generated files, large binaries.
- **domain-knowledge-looper**: Run the extractors over the repository service by service, append validated JSONL records to memories/repo/domain, and track which services are done.
- **extraction-gap-analyzer**: Compare the domain memory with the code and list what has no record: endpoints, topics, schemas, config, services, plus stale records whose source moved.
- **flaky-test-investigation**: Find why a test fails intermittently: reproduce it, classify the cause (product, test, data, order, environment) from traces and history, and propose the smallest honest fix.
- **incremental-execution**: Run only the tests affected by a change (by file, impact map or tag), then widen step by step, so feedback takes seconds instead of the whole suite.
- **k6-load-design**: Design a k6 load test for our own services: the question it answers, scenario shape, arrival rate, thresholds, data and how to read the result.
- **locator-healing**: Repair a locator broken by a UI change: find the element by its user-facing role and name, update the page object once, and record the change for the self-healing engine.
- **mcp-opportunity-mapper**: Find repeated manual steps in testing work that an MCP server tool could do (look-ups, data set-up, environment checks) and sketch the tool: name, inputs, outputs, safety.
- **memory-synthesizer**: Compress the domain records into a summary that fits a token budget (domain-summary.jsonl and .md), most important first, for assistants to load at the start of a task.
- **merged-review-report**: Combine findings from several review skills and tools into one de-duplicated, ranked report with a verdict, in markdown and JSON.
- **naming-review**: Review new or renamed identifiers, files and test titles for names that say what a thing is or does in the domain, consistently with the rest of the repository.
- **ops-workflow-analyzer**: Analyse an operational workflow (CI pipelines, release, environment set-up, nightly runs) for slow, manual, fragile or unowned steps, and propose fixes with their payoff.
- **pattern-extractor**: Extract the recurring patterns in API, testing and data code into a patterns catalog, with one canonical example each, so generated code copies the house style.
- **playwright-spec-review**: Review the changed lines of Playwright specs and page objects against the repository standards: locators, waiting, assertions, structure, independence, targets, titles.
- **requirements-checker**: Compare a story's acceptance criteria with the code and tests, and report each criterion as implemented, tested, both or missing, as JSON for the Jira memory.
- **saga-extractor**: Trace multi-step business flows across services and messages (Kafka, RabbitMQ, HTTP): steps, events, compensations, dead letters and the states an entity passes through.
- **scheduled-job-extractor**: Find scheduled and recurring work (cron, timers, CI schedules, nightly pipelines) and record what runs, when, what it touches and how to tell it failed.
- **schema-collection-extractor**: Extract data models: zod schemas, database tables and Mongo collections, their fields, constraints and status enums, as data-model records.
- **service-boundary-mapper**: Map the services and packages: what each owns, its public interface (HTTP, gRPC, topics, exports), what it depends on, and who calls it.
- **skill-catalog-router**: Pick the right skill, prompt or agent for a request from the kit catalog, explain why, and name the order to run them in.
- **test-data-design**: Design the data tests need: builders, seeded generators, boundary values, per-test isolation and clean-up, without real personal data.
- **test-generation-repo-style**: Write Playwright specs and Vitest unit tests that match this repository: same fixtures, page objects, data builders, titles, tags and folder layout as the nearest existing tests.
- **writing-plans**: Turn brainstormed ideas and acceptance criteria into a prioritised, levelled test plan table that reuses existing tests and names the data each case needs.
