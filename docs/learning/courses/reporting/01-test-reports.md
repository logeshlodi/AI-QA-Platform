# Reporting 1: test reports, evidence and trends

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Beginner to intermediate
- **Prerequisites:** [Debugging and reports](../playwright/04-debugging-and-reports.md)
- **Learning objectives:** by the end you can
  - choose between the [HTML](../../glossary.md#html), JUnit, [JSON](../../glossary.md#json) and Allure reports for a given reader;
  - collect the right evidence on failure: [traces](../../glossary.md#trace), screenshots and videos, without slowing every test;
  - read historical trends: pass rate, [flaky tests](../../glossary.md#flaky-test) and slow tests over many runs.

## Concept: report formats and their readers

### What it is

A **test report** is a file that says what ran and what happened. Each format has a reader. The **HTML
report** is for a person debugging one run. **JUnit [XML](../../glossary.md#xml)** is for [CI](../../glossary.md#ci) systems, which show it in their test
tabs. **JSON** is for scripts. **Allure** is a richer report for teams: steps, attachments, categories of
failure, history, and links to requirements.

### Why we need it

A red pipeline with only a console log makes every failure an investigation. The right report puts the
failing step, the evidence and the history in front of the right person in one click.

### Simple explanation

```ts
// One run, several readers (packages/playwright-framework/playwright.config.ts).
reporter: [
  ...consoleReporter(),                                  // you, watching the terminal
  ['html', { open: 'never' }],                           // you, debugging one run
  ['junit', { outputFile: 'test-results/junit.xml' }],   // the CI system's test tab
  ['json', { outputFile: 'test-results/results.json' }], // scripts
  ['allure-playwright', { resultsDir: 'allure-results' }], // the team: steps, categories, history
  ...historyReporter(),                                  // the run history and dashboard
],
```

```bash
pnpm report:html     # open the last HTML report
pnpm report:allure   # build the Allure report from every suite's results
```

### Analogy

One football match, several reports: the live commentary, the highlights with replays, the line in the
league table, and the season statistics. Each reader wants a different one.

### Diagram

```mermaid
flowchart LR
  RUN[one test run] --> H["HTML: you, one run"]
  RUN --> J["JUnit: the CI test tab"]
  RUN --> JS["JSON: scripts"]
  RUN --> A["Allure: the team, steps and categories"]
  RUN --> HI["history: trends over many runs"]
```

### Real-world example

A team's CI showed only "[exit code](../../glossary.md#exit-code) 1". Developers reran tests locally to see what failed, which took
longer than the fix. Publishing JUnit to the CI's test tab and keeping the HTML report as an artefact made
each failure readable in the browser.

### Enterprise and production example

Teams publish JUnit to the CI system and keep HTML reports and traces as short-lived artefacts. They build one
Allure report across suites with failure categories (product [bug](../../glossary.md#bug), test bug, environment), and link tests
to requirements.

### In this repository

- `packages/playwright-framework/playwright.config.ts`: console, HTML, JUnit, JSON, Allure and the history
  reporter from one run; on CI also blob reports (merged across shards) and [GitHub](../../glossary.md#github) annotations.
- `docs/reports.md`: the Allure report of every suite, the report hub, the [KPI](../../glossary.md#kpi) page and quarantined tests.
- `pnpm report:allure`, `report:hub`, `report:html`, `report:pdf` and `report:dashboard` build or open
  each view.
- Tests are linked to requirements with `annotation: requirement('SHOP-3')`, as
  `docs/tags-and-traceability.md` explains.

### When to use it and when not to

- HTML and traces for debugging; JUnit for CI tabs; Allure for teams and managers.
- JSON when a script needs the results.
- Not five reports nobody opens: publish what someone reads.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                   |
| --------------------------------------------- | ----------------------------------------------- |
| Every reader gets what they need from one run | Many outputs to store and clean up              |
| Failures readable without rerunning           | Reports can hold screenshots with personal data |

### Common mistakes

1. Only the console reporter on CI.
2. Reports uploaded only when the run passed.
3. No categories, so every failure looks the same.

### Best practices

- Upload reports with `if: always()`.
- Categorise failures, so product bugs stand out from environment problems.

### Production recommendations

Keep one cross-suite report for the team, short retention for raw artefacts, and a link from every
failure notification straight to its report.

### Told three ways

- **To a junior engineer:** open the HTML report to see what failed and why.
- **To a senior engineer:** HTML, JUnit, JSON, Allure and history from one run, categories, requirement
  links, artefacts always uploaded.
- **In an interview:** "One run writes HTML for debugging, JUnit for the CI tab, JSON for scripts, Allure
  for the team and our own history store. CI merges the shards first. Allure groups failures by category
  and links tests to requirements."

### Questions

- **Interview:** Which report does a CI system's test tab read?
  <details><summary>Answer</summary>JUnit XML.</details>
- **Coding:** Build the Allure report locally.
  <details><summary>Answer</summary>`pnpm report:allure`</details>
- **Scenario:** Developers rerun tests locally to find out what failed on CI. What is missing?
  <details><summary>Answer</summary>Published reports: JUnit in the CI tab and the HTML report as an artefact.</details>

## Concept: evidence on failure: traces, screenshots and videos

### What it is

**Evidence** is what a failed test leaves behind so a person can see why. [Playwright](../../glossary.md#playwright)'s **trace** is a
recording of every action, the page's state before and after, network calls and console output, opened in
the **Trace Viewer**. **Screenshots** show the page at the moment of failure; **videos** show the whole
test. Attachments such as a network log or service log lines add context.

### Why we need it

"[Locator](../../glossary.md#locator) not found" says little. The trace shows the page had an error banner where the button should be.
Evidence turns a rerun-and-watch session into a minute of reading.

### Simple explanation

```ts
use: {
  trace: 'on-first-retry',        // record when a test is retried: evidence for flaky tests, no cost on passes
  screenshot: 'only-on-failure',
  video: 'retain-on-failure',
},
```

```bash
npx playwright show-trace test-results/<test>/trace.zip   # open a trace
```

### Analogy

A flight recorder: you do not watch it on every flight, but after an incident it shows exactly what
happened, second by second.

### Diagram

```mermaid
flowchart LR
  T[test fails] --> R{retry}
  R --> TR["trace recorded on the retry"]
  T --> SS[screenshot at failure]
  T --> V[video kept]
  T --> NL["network log attached (auto fixture)"]
  TR --> TV["Trace Viewer: actions, DOM, network, console"]
```

### Real-world example

A test failed one run in twenty with "element not visible". Nobody could reproduce it. With traces on
retry, the next failure showed a cookie banner that appeared only for some regions, covering the button.

### Enterprise and production example

Teams record traces on retry (cheap) or on failure, keep videos only for failures, attach service logs by
correlation id, and keep artefacts for days, not months.

### In this repository

- `playwright.config.ts`: `trace: 'on-first-retry'`, `screenshot: 'only-on-failure'`,
  `video: 'retain-on-failure'`.
- The auto `networkLog` [fixture](../../glossary.md#fixture) attaches the network log to every failed test and names slow requests.
- [API](../../glossary.md#api) and data tests attach `api-calls.jsonl`, and Allure attaches the order service's log lines for the
  test's request id (`docs/reports.md`, "Correlation ids").
- The [Playwright course, chapter 4](../playwright/04-debugging-and-reports.md) teaches the Trace Viewer
  in depth.

### When to use it and when not to

- Traces on retry or on failure, always on CI.
- Videos for flows where timing matters.
- Not traces on every passing test: storage and time add up.

### Advantages and disadvantages

| Advantages                               | Disadvantages                                |
| ---------------------------------------- | -------------------------------------------- |
| Failures explained without rerunning     | Traces and videos take storage               |
| Flaky failures captured when they happen | Evidence can contain tokens or personal data |

### Common mistakes

1. `trace: 'off'` on CI.
2. Videos for every test.
3. Screenshots of pages with real customer data in shared reports.

### Best practices

- Evidence on retry or failure only.
- Redact or use fake data so evidence is safe to share.

### Production recommendations

Set artefact retention per kind (traces days, history months), and make the link to a failure's trace part
of the notification.

### Told three ways

- **To a junior engineer:** when a test fails, open its trace to see what the page looked like.
- **To a senior engineer:** traces on first retry, screenshots and videos on failure, network and service
  logs attached by correlation id.
- **In an interview:** "Traces are recorded on the first retry, so a flaky failure leaves evidence at no
  cost to passing tests. Screenshots and videos are kept only on failure. Every failed [UI](../../glossary.md#ui) test gets its
  network log, and API tests get the service's log lines for their request id."

### Questions

- **Interview:** Why `on-first-retry` for traces?
  <details><summary>Answer</summary>It captures evidence for failures and flaky tests without the cost on every pass.</details>
- **Coding:** Open a trace file.
  <details><summary>Answer</summary>`npx playwright show-trace <path>/trace.zip`</details>
- **Scenario:** A test fails one run in twenty and nobody can reproduce it. What do you turn on?
  <details><summary>Answer</summary>Traces on retry (with retries on CI), so the next failure is recorded.</details>

## Concept: historical trends

### What it is

**Historical trends** look at many runs instead of one. They show pass rate over time, which tests are **flaky**
(pass and fail on the same code), which are getting slower, and how long the suite takes. A **run
history** stores each run's results so these can be calculated.

### Why we need it

One run says "today it failed". Only history says "this test has failed on 3 of the last 20 runs with no
code change": the definition of flaky. Trends also show a suite slowly getting slower before it becomes a
problem.

### Simple explanation

```bash
AIQA_HISTORY=ui pnpm test      # record this run in the history
pnpm report:dashboard          # the HTML dashboard: pass rate, flaky, slowest tests
pnpm aiqa flaky                # flaky tests from the history
pnpm aiqa perf                 # metrics drifting from their usual level
```

### Analogy

A doctor looking at your blood pressure over a year rather than once: one reading can be nerves, a rising
line is a diagnosis.

### Diagram

```mermaid
flowchart LR
  R1[run 1] --> H["run history (.aiqa/history)"]
  R2[run 2] --> H
  RN[run N] --> H
  H --> D["dashboard: pass rate, flaky, slowest"]
  H --> CLI["aiqa flaky, aiqa perf"]
  H --> PG["Pushgateway, Prometheus, Grafana"]
```

### Real-world example

A suite's run time grew from 9 to 23 minutes over six months, a few seconds a week. Nobody noticed until
people stopped waiting for CI. A duration trend on the dashboard would have shown the first jump.

### Enterprise and production example

Teams keep months of run history in a database, and review the flaky list weekly. They [quarantine](../../glossary.md#quarantine) flaky tests with
an owner, and watch suite duration and pass rate as numbers with targets.

### In this repository

- `packages/reporting-engine`: the history reporter stores each run (SQLite or JSON, [ADR](../../glossary.md#adr) 0006), classifies
  failures by rules, renders the dashboard, and pushes metrics to the Pushgateway when it is set.
- `merge.config.ts` records history once from merged shards on CI.
- `aiqa flaky`, `aiqa perf` and `aiqa quarantine review` read the history; a quarantined test is released
  after 10 green runs in a row.
- The KPI page and the report hub (`docs/reports.md`) show trends across suites.

### When to use it and when not to

- History for every suite that runs on CI.
- Flaky detection from history, not from one rerun.
- Not trends from a mix of shards counted separately.

### Advantages and disadvantages

| Advantages                             | Disadvantages                             |
| -------------------------------------- | ----------------------------------------- |
| Flaky and slow tests become visible    | Needs storage that outlives CI workspaces |
| Decisions based on numbers, not memory | Renamed tests break their history         |

### Common mistakes

1. Calling a test flaky after one failure.
2. Counting each shard as a run.
3. Renaming tests freely, so their history is lost.

### Best practices

- Stable test titles; tags for grouping.
- Review the flaky list on a schedule, with owners.

### Production recommendations

Store history centrally, set targets for pass rate and duration, and alert when flaky counts or duration
cross them.

### Told three ways

- **To a junior engineer:** look at many runs to see which tests are flaky or getting slower.
- **To a senior engineer:** a run history store, rule-based failure classes, flaky and drift detection,
  quarantine with release after green runs, metrics to Prometheus.
- **In an interview:** "Every CI run is stored by our history reporter, once per run after shards merge.
  The dashboard and the aiqa commands show pass rate, flaky tests and metric drift. A quarantined test
  comes back after ten green runs in a row."

### Questions

- **Interview:** What makes a test flaky?
  <details><summary>Answer</summary>It passes and fails on the same code; history shows it.</details>
- **Coding:** Record a run in the history.
  <details><summary>Answer</summary>`AIQA_HISTORY=ui pnpm test`</details>
- **Scenario:** The suite is twice as slow as six months ago. How would you have seen it coming?
  <details><summary>Answer</summary>A duration trend on the dashboard, with a target.</details>

## Exercises

1. Open each report from one local run and write who each is for.
2. Find the flaky tests in your own run history.

## Hands-on lab

Run a journey twice with `AIQA_HISTORY=ui`, then `pnpm report:dashboard`. Make one test fail on purpose,
run again, and open its trace and screenshot from the HTML report.

## Mini project

Write a one-page "which report to open" guide for your team: config error, target down, [assertion](../../glossary.md#assertion),
timeout, flaky, slow.

## Quiz

1. When is the trace recorded here? <details><summary>Answer</summary>On the first retry.</details>
2. Which format do CI test tabs read? <details><summary>Answer</summary>JUnit.</details>
3. When does a quarantined test come back? <details><summary>Answer</summary>After 10 green runs in a row.</details>

## Flashcards

| Front        | Back                                               |
| ------------ | -------------------------------------------------- |
| HTML report  | One run, for debugging                             |
| JUnit XML    | Results for the CI system's test tab               |
| Allure       | Team report: steps, categories, history            |
| Trace Viewer | Actions, page state, network and console of a test |
| Run history  | Many runs: pass rate, flaky, slow                  |

## Summary

One run feeds several reports, each for a reader. Evidence (traces on retry, screenshots and videos on
failure, logs attached) explains failures without reruns. The run history turns runs into trends: flaky
tests, slow tests, duration.

## Revision

In a week, list the reporters in the config from memory and who reads each.

## See also

- Next in the course: Reporting 2, logs, metrics and traces.
- `docs/reports.md`.
