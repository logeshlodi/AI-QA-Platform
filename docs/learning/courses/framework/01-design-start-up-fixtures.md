# The framework 1: design, start-up and fixtures

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Fixtures, page objects and signing in](../playwright/03-fixtures-page-objects-auth.md)
- **Learning objectives:** by the end you can
  - explain why `@aiqa/playwright-framework` is split into layers, and find any file in it;
  - say what happens between typing `pnpm test` and the first test starting: config, environment and
    the setup projects;
  - read the [fixtures](../../glossary.md#fixture) file and say what each fixture does, when it is created and when it is cleaned up.

This course walks through this [repository](../../glossary.md#repository)'s own [Playwright](../../glossary.md#playwright) framework, file by file. The
[Playwright course](../playwright/README.md) teaches the tool; this course shows how one real framework
puts it together.

## Concept: why it is designed this way, and where things live

### What it is

The framework is the package `packages/playwright-framework`. Its code is in layers. Specs (`tests/`)
describe what the user gets; flows and [page objects](../../glossary.md#page-object) (`src/flows`, `src/pages`, `src/components`) know
how to drive the site; fixtures (`src/fixtures`) build those objects for each test. Below it, shared
packages hold configuration, errors and the engines (healing, reporting) that work without a browser.

### Why we need it

Each layer changes for a different reason. A new button changes one page object; a new journey adds one
spec; a new reporter changes the config. Keeping them apart means one change touches one place, and a
beginner always knows where to look.

### Simple explanation

```text
packages/playwright-framework/
  playwright.config.ts   projects, reporters, timeouts, retries: how a run is set up
  src/
    fixtures/index.ts    builds page objects, flows, the healer and checks for each test
    pages/               one class per page (BasePage, saucedemo/inventory.page.ts, ...)
    components/          repeated parts of pages (header, product card)
    flows/               journeys that use several pages (login, checkout)
    checks/              accessibility, console errors, security headers, network log
    healing/             the adapter between Playwright and the self-healing engine
    perf/                Web Vitals, throttling, memory, tracing
    data/users.ts        demo accounts (public, printed on the demo site)
    paths.ts             where run-time files go (.aiqa/)
  tests/
    setup/               health check, saved sign-in, clean-up: run before and after the suites
    journeys/ smoke/     the cross-browser suite
    locators/ features/  labs that teach one thing each, run once on Chromium
```

### Analogy

A restaurant: the menu (specs) says what the customer gets. The cooks (page objects and flows) know how
to make it, and the kitchen manager (fixtures) hands each cook the tools they need for each order and
clears up after.

### Diagram

```mermaid
flowchart TB
  SP["specs: tests/journeys/checkout.spec.ts"] --> FX["fixtures: src/fixtures/index.ts"]
  FX --> FL["flows: CheckoutFlow, LoginFlow"]
  FL --> PO["page objects and components"]
  FX --> HE["healer, checks, network log"]
  HE --> EN["engines: @aiqa/self-healing-engine, @aiqa/reporting-engine"]
  PO --> SH["@aiqa/shared: env, targets, errors"]
  EN --> SH
```

### Real-world example

A team kept [locators](../../glossary.md#locator), waits and [assertions](../../glossary.md#assertion) in each spec. A redesign of the cart changed one class name,
and forty specs failed. After moving locators into page objects, the next redesign was a one-file
change.

### Enterprise and production example

Large frameworks keep the same three layers (tests, page model, infrastructure) and add one rule: imports
only go down. The engines do not import Playwright, so they are unit tested in milliseconds and reused by
other tools.

### In this repository

- `docs/architecture.md`, "Three layers of code": imports only go down, and ESLint enforces that
  `shared` never imports Playwright and the engines never import the [test runner](../../glossary.md#runner).
- The Mandatory rules in `AGENTS.md`: locators live in page objects and components with
  `.describe()`, and specs import `test` and `expect` from the package's `src/fixtures`.
- `playwright.config.ts` comments say why each project exists: labs run once on Chromium, journeys and
  [smoke tests](../../glossary.md#smoke-test) run in every browser.

### When to use it and when not to

- Use these layers for any suite that will grow past a few specs or be read by others.
- For a one-off script or a spike, a single spec file is fine.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                                       |
| ------------------------------------------------- | --------------------------------------------------- |
| One change touches one layer; easy to find things | More files and folders than a flat suite            |
| Engines unit tested without a browser             | Newcomers must learn the layers before contributing |

### Common mistakes

1. Raw locators in specs "just this once".
2. Assertions about business outcomes inside page objects.
3. A `utils.ts` that collects everything that did not fit elsewhere.

### Best practices

- Put a new file next to the nearest example of the same kind.
- Start every file with a comment saying what it is for.

### Production recommendations

Write the layering rules into lint (restricted imports), not only into documents, so a review never
has to catch them.

### Told three ways

- **To a junior engineer:** specs say what, page objects say how, fixtures hand them out.
- **To a senior engineer:** downward-only imports, engines free of the runner, layering enforced by lint.
- **In an interview:** "The framework has specs, flows and page objects, and fixtures that build them.
  Shared code and engines sit below and never import Playwright; ESLint enforces that. A [UI](../../glossary.md#ui) change
  touches one page object, and the engines are unit tested in milliseconds."

### Questions

- **Interview:** Why must the engines not import the test runner?
  <details><summary>Answer</summary>So they stay plain [TypeScript](../../glossary.md#typescript): fast [unit tests](../../glossary.md#unit-test) and reuse from the [CLI](../../glossary.md#cli), agents and web app.</details>
- **Coding:** Where does a new "Orders" page object go?
  <details><summary>Answer</summary>`src/pages/<site>/orders.page.ts`, extending `BasePage`, registered as a fixture.</details>
- **Scenario:** A new teammate adds a locator to a spec. What do you point them to?
  <details><summary>Answer</summary>The page object for that page, and the AGENTS.md rule that locators live there.</details>

## Concept: start-up, configuration and environment loading

### What it is

Before any test runs, Playwright loads `playwright.config.ts`. The config reads the environment with
`loadEnv()`, which checks every variable with a [zod](../../glossary.md#zod) schema. It then builds the list of projects
(browsers and special suites) and reporters. The first projects to run are `setup` (a health check of
every demo site) and `auth` (one saved sign-in); the browser projects depend on them.

### Why we need it

A wrong setting should stop the run in one second with a clear message, not after ten minutes of
confusing failures. A demo site that is down should be found once, at the start, so its specs skip
instead of failing.

### Simple explanation

```ts
// playwright.config.ts, in order:
const env = loadEnv(); // 1. parse process.env with zod; ConfigError if anything is invalid

export default defineConfig<Options>({
  retries: env.CI ? 2 : 0, // 2. settings depend on where it runs
  reporter: [...consoleReporter(), ['html', { open: 'never' }] /* , ... */],
  use: { baseURL: targetUrl('saucedemo'), testIdAttribute: 'data-test' },
  projects: [
    { name: 'setup', testMatch: '**/health.setup.ts', teardown: 'cleanup' }, // 3. ping every site
    { name: 'auth', testMatch: '**/auth.setup.ts', dependencies: ['setup'] }, // 4. save a sign-in
    { name: 'chromium', use: devices['Desktop Chrome'], dependencies: ['setup', 'auth'] }, // 5. the tests
  ],
});
```

`targetUrl('saucedemo')` gives the hosted address, or `TARGET_SAUCEDEMO_URL` if set, so the same specs
can run against a local copy.

### Analogy

A pilot's pre-flight checklist: check the instruments (configuration), check the weather at the
destination (health check), board the passengers (saved sign-in), then take off (the tests).

### Diagram

```mermaid
sequenceDiagram
  participant You as pnpm test
  participant C as playwright.config.ts
  participant S as setup project
  participant A as auth project
  participant B as browser projects
  participant T as cleanup project
  You->>C: load config
  C->>C: loadEnv(): zod check, or ConfigError
  C->>S: health-check every demo target
  S-->>S: write .aiqa/targets.json
  S->>A: sign in once, save storage state
  A->>B: run specs (skip those whose target is down)
  B->>T: after all: attach target health, delete targets.json
```

### Real-world example

A suite read `process.env.BASE_URL` directly in twenty places. On a new [CI](../../glossary.md#ci) agent the variable was
missing, so every test opened "undefined/inventory.html" and timed out after thirty seconds each. One
checked `loadEnv()` would have stopped it at once with "BASE_URL: Required".

### Enterprise and production example

Teams validate configuration at start-up, keep one registry of environments and their health checks,
and use setup projects rather than `globalSetup`, so set-up shows in the report and the [trace](../../glossary.md#trace).

### In this repository

- `packages/shared/src/env.ts`: the zod schema for every variable (`HEAL_MODE`, `LOG_LEVEL`,
  `AI_ENABLED` …), cached by `loadEnv()`; an invalid value throws `ConfigError` listing each problem.
- `packages/shared/src/targets.ts`: the demo targets with their health paths, and `resolveTarget`, which
  lets `TARGET_<NAME>_URL` replace a hosted address.
- `tests/setup/health.setup.ts` pings every target (three tries each) and writes `.aiqa/targets.json`;
  `auth.setup.ts` saves a signed-in session; `cleanup.teardown.ts` attaches the health results and
  deletes the file, so tomorrow's run is not skipped for today's outage.
- The `aiqa` command-line tool reads `.env` from the repository root (`packages/cli/src/load-env-file.ts`);
  a variable already set in your [shell](../../glossary.md#terminal) wins.

### When to use it and when not to

- Setup projects for anything every test needs once per run: health checks, seeding, a saved sign-in.
- Environment variables for anything that differs between laptop, CI and cloud grids.
- Not a setup project for data one test needs: create that in the test or its fixture.

### Advantages and disadvantages

| Advantages                                         | Disadvantages                                             |
| -------------------------------------------------- | --------------------------------------------------------- |
| Bad settings stop the run at once, with the fix    | A schema to keep up to date as variables are added        |
| Set-up is visible in the report and can be retried | `--no-deps` skips set-up; you must know when that is safe |

### Common mistakes

1. Reading `process.env` directly in specs or page objects.
2. Putting real secrets in `.env.example`.
3. Running one project with `--no-deps` and getting stale `targets.json` results.

### Best practices

- Add a variable in three places together: the schema, `.env.example` with a fake value, and the docs.
- Give every target a health path that is cheap to call.

### Production recommendations

Fail fast on configuration and keep secrets in the CI system's secret store. Print the effective
settings (never secrets) in the run's metadata, as this config does with `healMode` and `aiEnabled`.

### Told three ways

- **To a junior engineer:** the config checks your settings, checks the sites are up, signs in once,
  then runs your tests.
- **To a senior engineer:** zod-validated env, a target registry with overridable [URLs](../../glossary.md#url), setup and
  teardown projects instead of global set-up, browser projects depending on them.
- **In an interview:** "Start-up validates the environment with zod and stops with a ConfigError if
  anything is wrong. A setup project health-checks every demo target and records the result. Specs
  whose target is down skip. An auth project saves a sign-in, and a teardown project clears the run's
  state."

### Questions

- **Interview:** Why a setup project instead of `globalSetup`?
  <details><summary>Answer</summary>It appears in the report and the trace, can use fixtures, and can have its own teardown.</details>
- **Coding:** Run the SauceDemo specs against a local copy on port 3000.
  <details><summary>Answer</summary>`TARGET_SAUCEDEMO_URL=http://localhost:3000 pnpm test`</details>
- **Scenario:** Every spec fails with "ConfigError: HEAL_MODE". What do you check?
  <details><summary>Answer</summary>The `HEAL_MODE` value in the environment: it must be off, suggest or runtime.</details>

## Concept: fixtures and hooks

### What it is

A **fixture** is something a test asks for by name (`async ({ inventoryPage }) => …`); Playwright creates
it before the test and cleans it up after. A fixture's **scope** is per test (the default) or per worker
(created once per worker process). An **auto** fixture runs for every test without being asked for.
**Hooks** (`beforeEach`, `afterEach`) run code around each test in one file.

### Why we need it

Every test needs fresh page objects, a fresh browser context and the same checks around it. Fixtures
give that without copy-paste, and their clean-up runs even when the test fails.

### Simple explanation

```ts
// src/fixtures/index.ts, simplified.
const pages = base.extend<{ inventoryPage: InventoryPage }>({
  // Per test: a new page object for each test, built on that test's page.
  inventoryPage: async ({ page }, use) => use(new InventoryPage(page)),
});

const core = base.extend<{ targetGuard: void }, { env: Env }>({
  // Per worker: parse the environment once per worker process.
  env: [async ({}, use) => use(loadEnv()), { scope: 'worker' }],
  // Auto: runs for every test; skips it if its demo site is down.
  targetGuard: [
    async ({ targetName, targetStatus }, use, testInfo) => {
      if (targetName && targetStatus[targetName] === false) testInfo.skip(true, 'target-down');
      await use(); // the test runs here; code after use() is clean-up
    },
    { auto: true },
  ],
});

export const test = mergeTests(healing, pages, checks, roles);

// A spec: a hook for this file, fixtures by name.
test.beforeEach(async ({ loginFlow }) => loginFlow.loginAs('standard'));
test('a customer buys two products', async ({ checkoutFlow, checkoutPage }) => {});
```

### Analogy

Fixtures are a hotel's room service: ask for towels by name and they appear when you arrive. They are
taken away when you leave, even if you leave in a hurry.

### Diagram

```mermaid
flowchart LR
  W["worker starts: env, targetStatus, roleState (once)"] --> T1[test 1]
  W --> T2[test 2]
  T1 --> A1["auto: targetGuard, timeBudget, networkLog"]
  A1 --> P1["asked for: inventoryPage, checkoutFlow, healer"]
  P1 --> R1[test body]
  R1 --> C1["clean-up after use(): attach network log, check budget, close"]
```

### Real-world example

A suite created page objects in `beforeEach` and stored them in variables shared by the file. Running
tests in parallel inside the file made two tests share one page object. Fixtures give each test its own,
so the problem cannot happen.

### Enterprise and production example

Fixtures are the framework's dependency injection: page objects, [API](../../glossary.md#api) clients, test data with clean-up,
signed-in sessions per role. Worker-scoped fixtures hold what is costly to build, such as a signed-in
session per role.

### In this repository

`packages/playwright-framework/src/fixtures/index.ts` merges four sets with `mergeTests`:

- **core** (inside `healing`): the `targetName` and `healMode` options, worker-scoped `env` and
  `targetStatus`, and the auto `targetGuard` that skips a spec whose site is down.
- **pages**: `loginPage`, `inventoryPage`, `cartPage`, `checkoutPage`, `loginFlow`, `checkoutFlow`.
- **checks**: `consoleErrors`; auto `timeBudget` (an "over-budget" note, a failure when
  `AIQA_ENFORCE_TIME_BUDGET=1`); auto `networkLog` (slow requests noted, the log attached when a test fails).
- **roles**: worker-scoped `roleState` signs in once per role per worker; `signedInPage` starts already
  signed in as `test.use({ role })`.
- **healing**: `healer`, the self-healing engine wired to the heal history and `HEAL_MODE` (next chapter).

Hooks are used sparingly: `tests/journeys/checkout.spec.ts` signs in with a `beforeEach` that asks
for the `loginFlow` fixture.

### When to use it and when not to

- A fixture for anything a test needs that has set-up or clean-up.
- Worker scope for costly things that are safe to share: never for data a test changes.
- A hook for steps every test in one file shares; a fixture when several files share them.

### Advantages and disadvantages

| Advantages                                              | Disadvantages                                |
| ------------------------------------------------------- | -------------------------------------------- |
| Created only when asked for; cleaned up even on failure | The fixture file grows and needs organising  |
| Shown in traces; options settable with `test.use`       | Hidden auto fixtures can surprise a newcomer |

### Common mistakes

1. Sharing a page object between tests through a variable outside the test.
2. Worker-scoped data that tests change, so tests depend on each other.
3. Forgetting that code after `use()` is the clean-up and must handle a failed test.

### Best practices

- Group fixtures by purpose and combine them with `mergeTests`.
- Document every auto fixture in a comment: it affects every test.

### Production recommendations

Measure fixture cost: a slow fixture multiplies by every test. Move costly, safe-to-share set-up to
worker scope or a setup project.

### Told three ways

- **To a junior engineer:** ask for what you need by name; Playwright makes it and tidies up.
- **To a senior engineer:** fixtures as dependency injection, scoped per test or worker, auto fixtures
  for cross-cutting checks, merged by purpose.
- **In an interview:** "Our fixtures file is the framework's container. Page objects and flows are
  per-test. The environment and a signed-in session per role are per-worker. Auto fixtures skip specs
  whose site is down, enforce a time budget and attach the network log to failures."

### Questions

- **Interview:** What runs after `await use()` in a fixture?
  <details><summary>Answer</summary>The clean-up, after the test, whether it passed or failed.</details>
- **Coding:** Make a test start signed in as the problem user.
  <details><summary>Answer</summary>`test.use({ role: 'problem' });` then ask for `signedInPage`.</details>
- **Scenario:** Two tests in one file interfere through a shared page object. Fix it.
  <details><summary>Answer</summary>Get the page object from a fixture in each test, not from a shared variable.</details>

## Exercises

1. Draw the folder tree of `src/` from memory, then check it.
2. List every auto fixture in `src/fixtures/index.ts` and what it adds to a test.

## Hands-on lab

Run `pnpm --filter @aiqa/playwright-framework exec playwright test tests/journeys/checkout.spec.ts --project=chromium`
and open the [HTML report](../../glossary.md#html). Find the `setup` and `auth` projects, the `target-up` annotations, and the
fixtures in a test's trace.

## Mini project

Add a `cartBadgeCount` fixture that returns a function reading the cart badge, use it in one spec. Then
explain why it is a fixture and not a page-object method (or why it should be one).

## Quiz

1. Which project runs first? <details><summary>Answer</summary>`setup`, the health check.</details>
2. Where does the environment get checked? <details><summary>Answer</summary>`loadEnv()` in `@aiqa/shared`, with zod.</details>
3. What does an auto fixture do? <details><summary>Answer</summary>Runs for every test without being asked for.</details>

## Flashcards

| Front          | Back                                                  |
| -------------- | ----------------------------------------------------- |
| Setup project  | Runs before the browser projects; shows in the report |
| `targets.json` | Which demo sites passed the health check this run     |
| Worker scope   | Created once per worker process                       |
| Auto fixture   | Runs for every test without being requested           |
| `mergeTests`   | Combines fixture sets into one `test`                 |

## Summary

The framework keeps specs, page objects and fixtures apart, with imports only going down. A run starts
by checking the environment, health-checking every demo site and saving a sign-in. Fixtures then give
each test fresh page objects, per-worker sessions and automatic checks, and clean up after it.

## Revision

In a week, explain from memory what happens between `pnpm test` and the first test.

## See also

- Next in the course: The framework 2, reporting, the [AI](../../glossary.md#ai) layer and the whole run.
- [Framework design](../../03-framework-design.md), the short version of this course.
- `docs/architecture.md`.
