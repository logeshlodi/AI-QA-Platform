# Playwright 2: the runner

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Beginner to intermediate
- **Prerequisites:** [Playwright 1: locators, actions and assertions](01-locators-actions-assertions.md)
- **Learning objectives:** by the end you can
  - read a `playwright.config.ts` and say what each setting does;
  - use projects for browsers, devices, set-up and kinds of test, with dependencies between them;
  - set the four timeouts on purpose, and use retries without hiding [flaky tests](../../glossary.md#flaky-test).

## Concept: the config and projects

### What it is

`playwright.config.ts` tells the [runner](../../glossary.md#runner) where the tests are, how to run them and what to report. A
**project** is a named group of settings, such as "the tests in Firefox" or "the tests on a phone".
One run can include many projects.

### Why we need it

Without a config, every command needs long flags, and every person runs the suite differently.
Projects let one suite run in Chromium, Firefox, WebKit and on phones, without copying any test.

### Simple explanation

```ts
export default defineConfig({
  testDir: './tests', // where the specs are
  fullyParallel: true, // tests in one file may run at the same time
  use: { baseURL: 'https://www.saucedemo.com', trace: 'on-first-retry' }, // for every test
  projects: [
    { name: 'setup', testMatch: '**/auth.setup.ts' }, // signs in once and saves the session
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, dependencies: ['setup'] },
  ],
});
```

`use` sets options for the tests; a project's own `use` overrides it. `dependencies` makes a project
wait for another one to pass first. Run one project with `npx playwright test --project=firefox`, or
pick tests by tag with `--grep @smoke`.

### Analogy

A school timetable. The timetable (the config) says when and where lessons happen. Each class (a
project) follows the same lessons (the tests) in its own room (a browser). Assembly (the set-up
project) happens before any lesson.

### Diagram

```mermaid
flowchart LR
  S[setup: health checks] --> A[auth: sign in once, save the session]
  A --> C[chromium]
  A --> F[firefox]
  A --> W[webkit]
  A --> M[mobile-chrome and mobile-safari]
  S -. teardown .-> T[cleanup]
```

### Real-world example

A shop supports Chrome, Safari and phones. Its team runs the [smoke tests](../../glossary.md#smoke-test) in all of them on every pull
request, and the full suite in Chromium only. That is two lines in the config, not two suites.

### Enterprise and production example

Large configs grow projects for kinds of test, each with its own timeout and retries: [UI](../../glossary.md#ui), visual,
accessibility, performance, synthetic monitoring. Set-up projects check that the environment is up
and sign in once, so hundreds of tests do not each sign in.

### In this repository

[`packages/playwright-framework/playwright.config.ts`](../../../../packages/playwright-framework/playwright.config.ts)
has:

- `setup` (health checks of every target, with `cleanup` as its teardown) and `auth`, which signs in once;
- `chromium`, `firefox` and `webkit`, which depend on them;
- `ux`, `lighthouse`, `perf` and `synthetic`, each matching its own folder with its own timeout;
- `mobile-chrome` (Pixel 7) and `mobile-safari` (iPhone 14), which run only the smoke tests.

Tags such as `@smoke` and `@regression` are listed in [tags and traceability](../../../tags-and-traceability.md);
`pnpm test:smoke` is `--grep @smoke`.

### When to use it and when not to

- Add a project for each browser, device or kind of test that needs different settings.
- Use a set-up project, not `globalSetup`, so set-up shows in the report and the [trace](../../glossary.md#trace).
- Do not make one project per feature; use folders and tags for that.

### Advantages and disadvantages

| Advantages                                       | Disadvantages                                                |
| ------------------------------------------------ | ------------------------------------------------------------ |
| One suite, many browsers and devices             | A long config is hard to read without comments               |
| Dependencies make set-up visible and run it once | A failing set-up project skips everything that depends on it |

### Common mistakes

1. Copying the same `use` settings into every project instead of setting them once at the top.
2. A test that only works when another runs first. Use a set-up project or a [fixture](../../glossary.md#fixture) instead.
3. `test.only` left in the code. `forbidOnly: true` in [CI](../../glossary.md#ci) makes that run fail.

### Best practices

- Comment each project with why it exists.
- Keep secrets out of the config; read them from environment variables.
- Name projects by what they are (`mobile-safari`), so reports read clearly.

### Production recommendations

In CI, turn on `forbidOnly`, set a fixed number of workers and add the `blob` reporter so shards can
be merged. This [repository](../../glossary.md#repository) does all three when `CI` is set.

### Told three ways

- **To a junior engineer:** the config says where tests are and how to run them; a project is a
  browser or device to run them in.
- **To a senior engineer:** projects are the unit of configuration; use dependencies for set-up and
  teardown, tags for selection, and keep CI-only settings behind the `CI` variable.
- **In an interview:** "I use projects for browsers, devices and kinds of test, with a set-up project
  that health-checks the targets and signs in once. Here the browser projects depend on setup and
  auth, and the mobile projects run only the smoke tests."

### Questions

- **Interview:** Set-up project or `globalSetup`?
  <details><summary>Answer</summary>A set-up project: it runs as tests, so it gets traces, reports
  and fixtures, and can have a teardown project.</details>
- **Coding:** Add a project that runs only `@smoke` tests in Firefox.
  <details><summary>Answer</summary>`{ name: 'firefox-smoke', use: { ...devices['Desktop Firefox'] }, grep: /@smoke/ }`</details>
- **Scenario:** Every browser project is skipped in CI. Where do you look?
  <details><summary>Answer</summary>The set-up project they depend on: it failed, so they did not run.</details>

## Concept: timeouts

### What it is

The limits on how long [Playwright](../../glossary.md#playwright) waits. There are four, set in the config:

| Timeout                 | What it limits                                                   | Here |
| ----------------------- | ---------------------------------------------------------------- | ---- |
| `timeout`               | one whole test, with its hooks and fixtures                      | 30 s |
| `expect.timeout`        | one web-first [assertion](../../glossary.md#assertion)'s retries | 7 s  |
| `use.actionTimeout`     | one action, such as a click or a fill                            | 10 s |
| `use.navigationTimeout` | one page load, such as `page.goto`                               | 30 s |

### Why we need it

Waiting forever hides problems and blocks the run. Waiting too briefly makes slow but healthy pages
fail. Each limit should match what it guards.

### Simple explanation

A click waits up to the action timeout for the element to be ready. An assertion retries up to the
expect timeout. The test as a whole stops at the test timeout, whatever it was doing. For one known
slow test, write `test.slow()`, which triples its timeout. For one slow step, pass `{ timeout }` to
that call only.

### Analogy

Cooking times. The recipe has a total time (the test timeout), and each step has its own: two minutes
to boil the kettle, ten to bake. If the kettle has not boiled in ten minutes, something is wrong;
you do not wait the whole afternoon.

### Diagram

```mermaid
flowchart TB
  T["Test timeout: 30 s for everything"]
  T --> N["page.goto: navigation timeout 30 s"]
  T --> A["click: action timeout 10 s"]
  T --> E["expect: expect timeout 7 s"]
```

### Real-world example

A report page takes 20 seconds to build. The team marks that one test `test.slow()` and gives its
assertion a 25-second timeout. The other 400 tests keep the short defaults, so a hung page still
fails fast everywhere else.

### Enterprise and production example

Teams set timeouts per project: a few seconds for [API](../../glossary.md#api) tests, longer for audits. They watch the
slowest tests in the report, because a timeout raised "just in case" turns every hang into minutes
of waiting in CI.

### In this repository

The config sets the four defaults above. The `ux` project allows 90 seconds and `lighthouse` 120,
because audits are slow by nature. [`auto-wait.spec.ts`](../../../../packages/playwright-framework/tests/features/auto-wait.spec.ts)
uses `test.slow()` and a 25-second assertion timeout for a page that is slow on purpose.

### When to use it and when not to

- Raise a timeout where the slowness is known and expected, and say why in a comment.
- Do not raise the global timeout to fix a flaky test. Find out what it is waiting for.

### Advantages and disadvantages

| Advantages                              | Disadvantages                                  |
| --------------------------------------- | ---------------------------------------------- |
| Hung tests stop; CI never waits forever | Too short a limit fails healthy but slow pages |
| Per-step timeouts keep the rest fast    | Four kinds of timeout confuse people at first  |

### Common mistakes

1. `timeout: 120_000` for the whole suite, "to be safe". A broken page now takes two minutes to fail.
2. An expect timeout longer than the test timeout: the test ends first, with a less useful message.
3. `waitForTimeout` instead of a timeout on the real condition.

### Best practices

- Keep defaults short; raise them locally with a reason.
- Read which timeout fired: the error says "Test timeout of 30000ms exceeded" or names the action.

### Production recommendations

Track the slowest tests and timeouts per run in the report history. A rising trend is an early
warning of a slower app or environment.

### Told three ways

- **To a junior engineer:** each kind of wait has a limit; mark a slow test with `test.slow()`.
- **To a senior engineer:** test, expect, action and navigation timeouts guard different things;
  keep defaults tight and raise them per project or per step.
- **In an interview:** "There are four: test, expect, action and navigation. Here they are 30, 7, 10
  and 30 seconds, with longer limits only for the audit projects and test.slow() for known slow pages."

### Questions

- **Interview:** What does `test.slow()` do?
  <details><summary>Answer</summary>Triples that test's timeout.</details>
- **Coding:** Give one assertion 20 seconds without changing the config.
  <details><summary>Answer</summary>`await expect(report).toBeVisible({ timeout: 20_000 });`</details>
- **Scenario:** A test fails with "Test timeout of 30000ms exceeded" but no step failed. Why?
  <details><summary>Answer</summary>The steps together took longer than the test allows, often
  slow set-up or many slow steps. Read the trace's timeline.</details>

## Concept: retries and flaky tests

### What it is

A **retry** runs a failed test again. If it passes on a retry, Playwright reports it as **flaky**: it
failed, then passed, with no change to the code.

### Why we need it

On a shared CI machine, a network blip can fail a good test. A retry keeps the build green for that
one blip. The flaky label makes sure nobody forgets it happened.

### Simple explanation

`retries: process.env.CI ? 2 : 0` retries up to twice in CI and never on a laptop, so you see failures
at once while developing. `trace: 'on-first-retry'` records a trace when a test is retried, which is
exactly the run you need to debug. `--repeat-each=10` runs a test ten times to prove it is stable.

### Analogy

A smoke alarm that goes off once while you make toast. You reset it (the retry), but you also note it.
If it goes off every morning, the problem is the alarm or the toaster, not bad luck.

### Diagram

```mermaid
flowchart LR
  R1[Run 1: fails] --> R2[Retry 1: passes]
  R2 --> F["Reported as flaky, with a trace"]
  F --> Q{Flaky often?}
  Q -- yes --> QA[Quarantine and fix]
  Q -- no --> OK[Keep watching]
```

### Real-world example

A team turned on three retries and stopped looking at flaky results. A year later, a third of the
suite was flaky and a real [bug](../../glossary.md#bug) that failed one time in three shipped, because "it passed on retry".

### Enterprise and production example

Teams combine retries with tracking. Flaky tests are counted per test across runs, the worst are
quarantined (still run, not blocking) and fixed, and new tests must pass many times before they merge.

### In this repository

- The config retries twice in CI only, records a trace on the first retry, and keeps the video of a
  failure.
- The CI job "New and changed specs, three times each" runs every changed spec three times with no
  retries, so a flaky new test is caught before it merges.
- [Quarantine](../../glossary.md#quarantine) ([`packages/shared/src/quarantine.ts`](../../../../packages/shared/src/quarantine.ts))
  takes a flaky test out of the gate without deleting it, and the history reporter feeds the flaky
  list on the dashboard.
- `pnpm test:shuffle` runs in a random order and prints the seed, to find tests that depend on order.

### When to use it and when not to

- Use a small number of retries in CI, with a trace on retry.
- Do not use retries locally, and never to make a known failing test pass.
- Do not raise retries to fix flakiness; find the cause (the flaky-test-investigation skill helps).

### Advantages and disadvantages

| Advantages                                      | Disadvantages                                              |
| ----------------------------------------------- | ---------------------------------------------------------- |
| One-off blips do not block the team             | Hide real intermittent bugs if nobody reads the flaky list |
| The retry's trace shows exactly what went wrong | Make the slowest runs slower                               |

### Common mistakes

1. Treating "passed on retry" as passed.
2. Tests that share data, so they fail only when run in parallel or in another order.
3. Retrying a test that changes data, so the retry starts from a different state.

### Best practices

- Every test sets up its own data and runs alone, in any order, in parallel.
- Investigate a flaky test from its trace, then fix the cause: a wait, data, order or the app.

### Production recommendations

Publish the flaky rate per test, quarantine the worst, and require new specs to pass repeatedly before
merge, as this repository's changed-specs job does.

### Told three ways

- **To a junior engineer:** a retry runs a failed test again; "flaky" means it needed one, and that
  needs fixing.
- **To a senior engineer:** retries buy stability for the team, not for the test; pair them with
  traces on retry, flaky tracking, quarantine and repeat-runs for new specs.
- **In an interview:** "I retry twice in CI only, with a trace on the first retry, and I treat flaky
  as a bug. Here new specs must pass three times with no retries before merging, and quarantine keeps
  a flaky test running without blocking."

### Questions

- **Interview:** Why no retries locally?
  <details><summary>Answer</summary>You want to see a failure at once while you develop; a retry would
  hide it.</details>
- **Coding:** Prove a new test is stable before you push.
  <details><summary>Answer</summary>`npx playwright test my.spec.ts --repeat-each=10 --retries=0`</details>
- **Scenario:** A test is flaky only in CI. Name three likely causes.
  <details><summary>Answer</summary>A missing or wrong wait, shared data with another parallel test,
  and a slower environment exposing a race in the app.</details>

## Exercises

1. Read this repository's config and draw its projects and their dependencies.
2. Write which timeout fires first for a click on an element that never appears, and why.

## Hands-on lab

Run `pnpm --filter @aiqa/playwright-framework exec playwright test tests/smoke --project=firefox`,
then the same with `--project=mobile-safari`. Then run one spec with `--repeat-each=5 --retries=0`
and read the [HTML report](../../glossary.md#html) (`pnpm report:html`).

## Mini project

Add a project `firefox-smoke` to a copy of the config that runs only `@smoke` tests in Firefox, with
one retry and a trace on every retry. Explain each line in a comment.

## Quiz

1. What does `dependencies` do in a project? <details><summary>Answer</summary>Runs that project only after the named ones pass.</details>
2. Name the four timeouts. <details><summary>Answer</summary>Test, expect, action, navigation.</details>
3. What does "flaky" mean in a report? <details><summary>Answer</summary>It failed, then passed on a retry.</details>

## Flashcards

| Front            | Back                                      |
| ---------------- | ----------------------------------------- |
| Project          | A named group of settings for a run       |
| Set-up project   | Runs first; others depend on it           |
| `test.slow()`    | Triples one test's timeout                |
| `forbidOnly`     | Fails the run if a `test.only` is left in |
| `on-first-retry` | Record a trace when a test is retried     |

## Summary

The config sets where tests are, how they run and how they report. Projects give one suite many
browsers, devices and kinds of test, with set-up first. Four timeouts guard different waits; keep them
tight. Retries keep CI calm, but every flaky result is a bug to fix.

## Revision

In a week, write a small config from memory with a set-up project, two browsers and CI-only retries.

## See also

- [Playwright 1: locators, actions and assertions](01-locators-actions-assertions.md).
- Next in the course: Playwright 3, fixtures, [page objects](../../glossary.md#page-object) and authentication.
- [Framework design](../../03-framework-design.md); [the flaky-test-investigation skill](../../../../ai-kit/skills/flaky-test-investigation/SKILL.md).
