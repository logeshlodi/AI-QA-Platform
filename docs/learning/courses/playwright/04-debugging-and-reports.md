# Playwright 4: debugging and reports

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Playwright 3: fixtures, page objects and signing in](03-fixtures-page-objects-auth.md)
- **Learning objectives:** by the end you can
  - step through a test with the Inspector, [UI](../../glossary.md#ui) mode and `page.pause()`;
  - read a [trace](../../glossary.md#trace) to find why a test failed, without running it again;
  - choose reporters and evidence (screenshots, videos, attachments) for a team and for [CI](../../glossary.md#ci).

## Concept: debugging a test while it runs

### What it is

[Playwright](../../glossary.md#playwright) has tools to watch a test step by step: **UI mode** (`--ui`), the **Inspector**
(`--debug`, or `page.pause()` in the code), a visible browser (`--headed`), and **codegen**, which
writes a test from what you click.

### Why we need it

Reading code tells you what a test should do; watching it tells you what it does. Most "it fails
and I do not know why" questions end the moment you see the page at the step that failed.

### Simple explanation

```bash
npx playwright test login.spec.ts --ui        # UI mode: run, watch, time-travel through each step
npx playwright test login.spec.ts --debug     # Inspector: pause before each action, step forward
npx playwright test --headed --project=chromium   # just show the browser
npx playwright codegen https://www.saucedemo.com  # click around; it writes the code and suggests locators
```

In the Inspector, "Pick [locator](../../glossary.md#locator)" shows which locator Playwright would use for any element you point
at. `await page.pause()` stops the test at that line when you debug, and does nothing in a normal run.

### Analogy

A football replay. Watching the match live, you see that a goal happened. The replay, slowed down and
paused, shows who touched the ball and where the defender stood.

### Diagram

```mermaid
flowchart LR
  F[A test fails] --> U{Can you run it locally?}
  U -- yes --> UI[UI mode or --debug: watch each step]
  U -- no, only in CI --> T[Open the trace from the CI report]
  UI --> L[Pick locator: check what matches]
  T --> L
  L --> X[Fix the test or report the bug]
```

### Real-world example

A test fails on "element is not visible". In UI mode the tester sees a cookie banner covering the
button, which only appears for new visitors. The fix is to accept the banner in a [fixture](../../glossary.md#fixture), not to
force the click.

### Enterprise and production example

Teams agree a debugging routine. Reproduce with `--repeat-each` and UI mode, and read the trace. Decide
whether the cause is the test, the data, the environment or the product, and only then change code.
The [VS Code](../../glossary.md#vs-code) extension lets anyone run one test with a browser and breakpoints.

### In this repository

- `pnpm test:debug` runs the Chromium project with `--debug`; `test:headed` shows the browser.
- [`tests/features/debugging.spec.ts`](../../../../packages/playwright-framework/tests/features/debugging.spec.ts)
  shows `page.pause()`, which "does nothing in a normal run because it is behind `PWDEBUG`".
- `.vscode/extensions.json` recommends the Playwright Test extension.
- The `flaky-test-investigation` skill turns the routine into steps.

### When to use it and when not to

- UI mode while writing or changing a test.
- The Inspector to step through a failing one.
- Not in CI: there nobody can click. CI relies on traces (next concept).
- Never [commit](../../glossary.md#commit) `page.pause()` outside a debugging example; `playwright/no-page-pause` is an error here.

### Advantages and disadvantages

| Advantages                                | Disadvantages                                      |
| ----------------------------------------- | -------------------------------------------------- |
| See the page at the exact failing step    | Needs the failure to happen on your machine        |
| Codegen and "pick locator" teach locators | Codegen's first locator is not always the best one |

### Common mistakes

1. Adding `console.log` everywhere instead of opening UI mode.
2. Keeping codegen's output as it is: review its locators and add [assertions](../../glossary.md#assertion).
3. Debugging a CI-only failure locally for hours instead of opening its trace.

### Best practices

- Reproduce first, at a known seed, then debug one test at a time.
- Use "pick locator" to check that a locator matches one element.

### Production recommendations

Document the team's debugging routine, keep `page.pause()` out of committed specs by lint, and make
sure every CI failure has a trace attached, so nobody needs to reproduce it locally.

### Told three ways

- **To a junior engineer:** run the test with `--ui` and watch it; use "pick locator" to check locators.
- **To a senior engineer:** UI mode and the Inspector locally, traces in CI; reproduce before changing
  anything.
- **In an interview:** "Locally I use UI mode or --debug and pick locator; for CI failures I go
  straight to the trace. Here pnpm test:debug runs the Inspector and page.pause() is lint-banned outside
  the debugging example."

### Questions

- **Interview:** What does `page.pause()` do in a normal run?
  <details><summary>Answer</summary>Nothing; it only pauses when the test runs in debug mode.</details>
- **Coding:** Open the Inspector for one test named "locked-out".
  <details><summary>Answer</summary>`npx playwright test -g "locked-out" --debug`</details>
- **Scenario:** A test fails only in CI. Do you start with `--debug`?
  <details><summary>Answer</summary>No: open the trace from the CI run first.</details>

## Concept: traces and the Trace Viewer

### What it is

A **trace** is a recording of a test run. It holds every action, with a screenshot before and after
each one, and the page's [HTML](../../glossary.md#html) at each step. It also holds network calls, console messages and the source line. The **Trace Viewer**
(`npx playwright show-trace trace.zip`) opens it like a video you can pause anywhere.

### Why we need it

A failure in CI happens on a machine you cannot see, maybe once in twenty runs. The trace lets you
look at the page exactly as it was at the failing step, without running anything again.

### Simple explanation

Set `trace: 'on-first-retry'` in the config: a test that fails and is retried records a trace of the
retry. `'retain-on-failure'` records every test and keeps only the failures' traces. Open one with
`npx playwright show-trace path/to/trace.zip`, from the HTML report, or at trace.playwright.dev in a
browser.

In the viewer, the timeline is at the top and the actions are on the left. The page snapshot is in the
middle, and you can inspect it like a live page. Tabs show network, console, source and errors.

### Analogy

An aeroplane's black box. After a problem, investigators do not fly the plane again; they read what
every instrument recorded, second by second.

### Diagram

```mermaid
flowchart TB
  TR[trace.zip] --> TL[Timeline: screenshots over time]
  TR --> AC[Actions: each step and its duration]
  TR --> SN[Snapshot: the page before and after, inspectable]
  TR --> NW[Network: every request and response]
  TR --> CO[Console and errors]
  TR --> SRC[Source: the line that ran]
```

### Real-world example

A checkout test fails once a week in CI with "Expected: 1, Received: 0" on the cart badge. The trace's
network tab shows the add-to-cart request returned 500 at that moment: a product [bug](../../glossary.md#bug), reported with
the trace attached.

### Enterprise and production example

Traces are kept as CI artifacts for failed tests for a few days, linked from the report and from the
bug ticket. Some teams split long tests into trace chunks, so a failure opens on the phase that
matters.

### In this repository

- The config records `trace: 'on-first-retry'`, keeps the video of a failure (`retain-on-failure`) and
  a screenshot `only-on-failure`.
- `debugging.spec.ts` shows trace chunks: one trace per phase of a long test.
- The [bug report](../../glossary.md#bug-report) template asks for `trace.zip` whenever a browser test failed.

### When to use it and when not to

- Use it for every CI failure, and whenever a test fails in a way you do not understand.
- Do not record traces for every passing test in big suites: they cost time and disk. Use
  on-first-retry or retain-on-failure.

### Advantages and disadvantages

| Advantages                                                     | Disadvantages                                         |
| -------------------------------------------------------------- | ----------------------------------------------------- |
| See the failure exactly as it happened, offline                | Traces can be large and take time to upload           |
| Network, console and [DOM](../../glossary.md#dom) in one place | Can contain personal data or tokens: handle with care |

### Common mistakes

1. `trace: 'off'` in CI, so the first failure needs a rerun to debug.
2. Reading only the error message, not the snapshot before the failing step.
3. Sharing traces publicly that hold real session cookies.

### Best practices

- Look at the step before the failure: the cause is usually there.
- Check the network tab for failed or slow requests.
- Use test data and test accounts, so traces are safe to share in a team.

### Production recommendations

Upload traces of failed tests as CI artifacts with a short retention, and link them from the report.
Redact tokens in logs and network bodies; this [repository](../../glossary.md#repository)'s log redaction does that for its services.

### Told three ways

- **To a junior engineer:** open the trace of a failed test and look at the page at the failing step.
- **To a senior engineer:** traces on first retry or on failure, kept as artifacts; read snapshot,
  network and console before touching code.
- **In an interview:** "For a CI failure I open its trace: the action list, the snapshot before and
  after, the network and the console. Here traces are recorded on the first retry and the bug template
  asks for trace.zip."

### Questions

- **Interview:** What is in a Playwright trace?
  <details><summary>Answer</summary>Actions, before and after snapshots, screenshots, network,
  console, errors and source lines.</details>
- **Coding:** Record traces for every test, keeping only the failures'.
  <details><summary>Answer</summary>`use: { trace: 'retain-on-failure' }`</details>
- **Scenario:** The trace shows the click happened but the page did not change. What next?
  <details><summary>Answer</summary>Check the network tab and console for the request the click
  should have sent, and its response.</details>

## Concept: reports and evidence

### What it is

**Reporters** turn results into something people and tools read: `list` in the [terminal](../../glossary.md#terminal), `html` for
people, `junit` and `json` for CI and other tools, `blob` for merging shards, and Allure for one
report across many suites. **Evidence** is what a failure carries: screenshots, videos, traces and
attachments.

### Why we need it

A red build is only useful if someone can see what failed and why, quickly. Different readers need
different formats: a developer wants the trace, a manager wants the trend, CI wants JUnit.

### Simple explanation

```ts
reporter: [
  ['list'],                                              // the terminal
  ['html', { open: 'never' }],                           // npx playwright show-report
  ['junit', { outputFile: 'test-results/junit.xml' }],   // for CI dashboards
  ['allure-playwright', { resultsDir: 'allure-results' }],
],
use: { screenshot: 'only-on-failure', video: 'retain-on-failure', trace: 'on-first-retry' },
```

Inside a test, `testInfo.attach('name', { body, contentType })` adds any file to the report, such as
a response body or a log.

### Analogy

A school report. The pupil reads the comments, the parents read the grades, and the school's system
reads the numbers. One term, three formats, each for its reader.

### Diagram

```mermaid
flowchart LR
  RUN[Test run] --> LIST[list: terminal]
  RUN --> HTML[HTML report: people, with traces]
  RUN --> JUNIT[JUnit XML: CI dashboards]
  RUN --> JSON[JSON: scripts and history]
  RUN --> BLOB[blob: merge sharded runs]
  RUN --> ALLURE[allure-results] --> AREP[Allure report: every suite, trends]
```

### Real-world example

A team ran four shards in CI and got four HTML reports nobody read. With the blob reporter and one
`merge-reports` step, they got one report per run, linked from the [pull request](../../glossary.md#pr).

### Enterprise and production example

Companies feed JUnit or Allure results into a dashboard with history: pass rate, [flaky tests](../../glossary.md#flaky-test), slowest
tests, and failures by feature. Evidence is kept for a fixed time for audits, without personal data.

### In this repository

- The config writes `html`, `junit`, `json` and Allure results, plus `blob` and `github` in CI, and a
  history reporter that records every run.
- [`docs/reports.md`](../../../reports.md) explains `pnpm report:allure` (one Allure report for every
  suite), `pnpm report:hub` (one page linking every report) and `pnpm report:dashboard` (trends, flaky
  tests and failures).
- Every test keeps a network log and attaches it when it fails (`src/checks/network-log.ts`).

### When to use it and when not to

- HTML for people, JUnit for CI, blob when sharding, Allure when you combine many suites.
- Do not keep videos of every passing test; keep evidence for failures.

### Advantages and disadvantages

| Advantages                             | Disadvantages                               |
| -------------------------------------- | ------------------------------------------- |
| Each reader gets the format they need  | Several reporters slow a large run a little |
| History shows trends no single run can | Reports nobody reads are just disk space    |

### Common mistakes

1. Only a terminal reporter in CI, so failures are a wall of text in the log.
2. Screenshots of every step "just in case": slow, and noise in the report.
3. Not merging shard reports, so one run has four partial reports.

### Best practices

- Name tests for what the user gets: the report then reads like a list of features.
- Attach the evidence a developer needs (the response body, the log), not everything.
- Link the report from the pull request.

### Production recommendations

Publish one merged report per CI run, keep history, track flaky and slow tests, and set a retention
period for evidence. This repository publishes Allure and the report hub, and keeps run history.

### Told three ways

- **To a junior engineer:** open the HTML report after a run; failures come with a screenshot, video and trace.
- **To a senior engineer:** pick reporters per reader, merge shards with blob, aggregate suites in
  Allure, and keep history for trends.
- **In an interview:** "I use HTML for people, JUnit for CI, blob to merge shards, and Allure to
  combine suites with history. Here the config writes all of them, report:allure merges every suite,
  and the dashboard shows flaky and slow tests."

### Questions

- **Interview:** What is the blob reporter for?
  <details><summary>Answer</summary>Saving results of each shard so `merge-reports` can build one report.</details>
- **Coding:** Attach a [JSON](../../glossary.md#json) response body to the report.
  <details><summary>Answer</summary>`await testInfo.attach('response', { body: JSON.stringify(data), contentType: 'application/json' })`</details>
- **Scenario:** A manager asks "are we getting more stable?". Which report answers?
  <details><summary>Answer</summary>One with history: the dashboard's pass rate and flaky trend.</details>

## Exercises

1. Run one spec with `--ui`, and use "pick locator" on three elements.
2. Write down the three files a failed test in CI leaves behind, and who reads each.

## Hands-on lab

Break a locator in a SauceDemo spec, run it with `--retries=1`, then open the HTML report
(`pnpm report:html`) and the trace of the retry. Find the failing step and the snapshot before it.
Then run `pnpm report:allure` and `pnpm report:serve`, and find the same failure there.

## Mini project

Add an attachment to a test that saves the cart's contents as JSON when it fails, and check that it
appears in both the HTML and the Allure report.

## Quiz

1. How do you open a trace? <details><summary>Answer</summary>`npx playwright show-trace trace.zip`, or from the HTML report.</details>
2. Which reporter merges shards? <details><summary>Answer</summary>`blob`, then `merge-reports`.</details>
3. What does `--ui` give you? <details><summary>Answer</summary>UI mode: run, watch and time-travel through each step.</details>

## Flashcards

| Front             | Back                                              |
| ----------------- | ------------------------------------------------- |
| Trace             | A full recording of a run, opened in Trace Viewer |
| `on-first-retry`  | Record a trace when a failed test is retried      |
| Inspector         | Step through a test (`--debug`)                   |
| `blob` reporter   | Shard results to merge into one report            |
| `testInfo.attach` | Add any file to the report                        |

## Summary

Watch tests locally with UI mode and the Inspector. Read CI failures from their traces. Give each
reader the right report, merge shards, and keep the evidence a developer needs, not everything.

## Revision

In a week, open a trace without help and name the five tabs that matter.

## See also

- [Playwright 3: fixtures, page objects and signing in](03-fixtures-page-objects-auth.md).
- Next: [Playwright 5: the network](05-the-network.md).
- [Reports: Allure, the report hub, KPIs and correlation ids](../../../reports.md).
