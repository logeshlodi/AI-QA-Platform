# The framework 2: reporting, the AI layer and the whole run

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Design, start-up and fixtures](01-design-start-up-fixtures.md)
- **Learning objectives:** by the end you can
  - name every report a run produces, where it goes and who reads it, and say how logging works here;
  - explain the [AI](../../glossary.md#ai) layer: what self-healing does in each mode, and why AI is optional;
  - [trace](../../glossary.md#trace) one test from `pnpm test` to the dashboard, including retries, shards and [quarantine](../../glossary.md#quarantine).

## Concept: utilities, reporting and logging

### What it is

**Utilities** are the helpers specs and [fixtures](../../glossary.md#fixture) share: checks (accessibility, console errors, security
headers, a network log) and performance helpers. **Reporters** turn results into files people read: a
console list, an [HTML report](../../glossary.md#html), JUnit and [JSON](../../glossary.md#json) for tools, Allure, and this [repository](../../glossary.md#repository)'s own run history.
**Logging** writes what the code did, for someone debugging later.

### Why we need it

A failure is only useful if someone can see why it failed, quickly. Different readers need different
views: a developer wants the trace, a [CI](../../glossary.md#ci) system wants JUnit, a manager wants the pass rate over time.

### Simple explanation

```ts
// playwright.config.ts: every run writes all of these.
reporter: [
  ...consoleReporter(),                 // the terminal: 'list' unless PW_CONSOLE_REPORTER says otherwise
  ['html', { open: 'never' }],          // playwright-report/: traces, screenshots, steps
  ['junit', { outputFile: 'test-results/junit.xml' }],   // for CI test tabs
  ['json', { outputFile: 'test-results/results.json' }], // for scripts
  ['allure-playwright', { resultsDir: 'allure-results' }],
  ...(env.CI ? [['blob'], ['github']] : []), // shards merged later; notes on the pull request
  ...historyReporter(),                 // when AIQA_HISTORY is set: run history and dashboard
],
```

The utilities in `src/checks/` and `src/perf/` are used through fixtures or imported by specs; an
auto fixture attaches the network log to every failed test.

### Analogy

One football match, many reports: the live commentary (console), the match highlights with replays
(HTML report and trace), the league table entry (JUnit), and the season statistics (run history).

### Diagram

```mermaid
flowchart LR
  R[A test run] --> C[console list]
  R --> H["HTML report and traces"]
  R --> J["JUnit and JSON: CI, scripts"]
  R --> A[Allure results]
  R --> HI["history reporter: .aiqa/history"]
  HI --> D["HTML dashboard, aiqa CLI"]
  HI --> P["Pushgateway, then Grafana (when the stack is up)"]
```

### Real-world example

A team had only the console output on CI. A [flaky](../../glossary.md#flaky-test) checkout failure was "Timeout 30000ms exceeded", with
nothing else. Keeping traces on retry and attaching the network log showed the payment request took 31
seconds, which was the real [bug](../../glossary.md#bug).

### Enterprise and production example

Teams keep a short-term artefact (HTML report and traces) for debugging one run and a long-term store
(run history) for trends: pass rate, flaky tests, slowest tests. Logs are structured JSON with a level,
and tokens are redacted before anything is written.

### In this repository

- `packages/reporting-engine/src/config.ts`: `consoleReporter()` and `historyReporter()`, both set from
  the environment, so the config stays one list.
- `packages/reporting-engine/src/playwright-reporter.ts`: the history reporter stores each run, classifies
  failures by rules (`classifyByRules`), renders the dashboard and pushes metrics when a Pushgateway is set.
- `merge.config.ts`: CI runs the [UI](../../glossary.md#ui) suite in three shards; `playwright merge-reports` combines them, and
  history is recorded once, from the merged result.
- Logging: `packages/shared/src/logger.ts` gives a structured pino logger at `LOG_LEVEL`, and
  `redact.ts` removes secrets. Framework code itself reports through annotations and attachments in the
  report, which is where a tester looks first.

### When to use it and when not to

- The HTML report and trace for debugging one failure.
- The run history and dashboard for trends and flaky tests.
- Logs for libraries and services; annotations and attachments for what a test reader needs.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                                   |
| ------------------------------------------------- | ----------------------------------------------- |
| Every reader gets the view they need from one run | Many outputs to store and clean up              |
| History makes flaky and slow tests visible        | Reports with screenshots can hold personal data |

### Common mistakes

1. Only the console reporter on CI.
2. Logging full request bodies with tokens.
3. Recording history once per shard, so each run is counted three times.

### Best practices

- Attach evidence (network log, screenshots) to failures, not to every passing test.
- Redact before writing, not after.

### Production recommendations

Keep traces "on first retry" to balance cost and evidence, keep history in a store that outlives CI
workspaces, and set a retention period for reports.

### Told three ways

- **To a junior engineer:** open the HTML report and the trace first; they show what happened.
- **To a senior engineer:** console, HTML, JUnit, JSON, Allure and a history store from one run; shards
  merged before history; failures carry the network log.
- **In an interview:** "One run feeds several readers: HTML and traces for debugging, JUnit for the CI
  tab, Allure, and our own history reporter. That reporter classifies failures by rules and drives a
  dashboard. CI shards are merged before history is recorded, so each run counts once."

### Questions

- **Interview:** Why is history recorded from `merge.config.ts` on CI?
  <details><summary>Answer</summary>Each shard is a slice; recording from the merged result counts the run once.</details>
- **Coding:** Use the dot reporter in the [terminal](../../glossary.md#terminal) for one run.
  <details><summary>Answer</summary>`PW_CONSOLE_REPORTER=dot pnpm test`</details>
- **Scenario:** A failure shows only "Timeout exceeded". Where do you look next?
  <details><summary>Answer</summary>The trace and the attached network log in the HTML report.</details>

## Concept: the AI layer

### What it is

The AI layer is optional help on top of normal tests. Its main part in the framework is
**self-healing**. When a [locator](../../glossary.md#locator) finds nothing, the healer looks for the same element by its stored
fingerprint (test id, role and name, text, attributes). Then, depending on `HEAL_MODE`, it fails with a
suggested fix or carries on with the healed locator. A local model, when `AI_ENABLED=true`, only breaks
ties between candidates.

### Why we need it

A renamed button breaks tests that are otherwise right. Healing turns "element not found" into "this is
probably the element, here is the new locator", which saves the time spent hunting for it. Keeping AI
optional means the suite works the same on a laptop with no model.

### Simple explanation

```ts
// In a page object or spec:
const login = await healer.locate('LoginPage.loginButton', page.locator('#login-button'));
await login.click();

// What happens, by HEAL_MODE:
//   off      the original error, unchanged
//   suggest  fail, with a heal report and a pasteable fix attached (the default)
//   runtime  continue with the healed locator, and record it
// Source files are never rewritten; a person reviews the suggested change.
```

A candidate is accepted only if it matches one element and scores at least `HEAL_THRESHOLD` (0.75 by
default) against the fingerprint.

### Analogy

A sat-nav that finds a detour when a road is closed. In "suggest" mode it tells you the detour and stops;
in "runtime" mode it takes the detour and writes it in the log. It never repaints the map itself.

### Diagram

```mermaid
flowchart TB
  L[locator finds nothing] --> M{HEAL_MODE}
  M -- off --> E[original error]
  M -- suggest or runtime --> F[stored fingerprint?]
  F -- no --> E
  F -- yes --> S["rule strategies: test id, role, text, attributes"]
  S --> T{one clear candidate over the threshold?}
  T -- tie, and AI_ENABLED --> AI[local model breaks the tie]
  AI --> T
  T -- no --> E
  T -- yes, suggest --> SG[fail with the fix attached]
  T -- yes, runtime --> RT[continue, record the healing]
```

### Real-world example

A team turned on a tool that rewrote locators in the source automatically. A redesign moved a "Delete"
button where "Cancel" used to be, the tool "healed" to the wrong button, and a test deleted data it
should have kept. Suggest-by-default with a threshold and human review avoids that.

### Enterprise and production example

Teams use healing as a triage aid, not as a way to hide breakages. They use suggest mode in [pull requests](../../glossary.md#pr),
runtime mode only in long scheduled runs where a broken locator would waste hours. Every healing is
reviewed and fixed in the [page object](../../glossary.md#page-object).

### In this repository

- `packages/playwright-framework/src/healing/healer.ts`: the `Healer` adapter, with the three modes.
- `packages/self-healing-engine/src/strategies.ts`: the rule strategies and `LlmStrategy`; the
  `healer` fixture passes the model strategy only as a `tieBreaker`, and only when `AI_ENABLED` is true.
- `packages/shared/src/env.ts`: `HEAL_MODE` (default `suggest`), `HEAL_THRESHOLD` (default 0.75),
  `AI_ENABLED` (default false) and the Ollama settings.
- `docs/architecture.md`, "The AI layer": nothing a model returns is trusted as is.

### When to use it and when not to

- Suggest mode while a suite is being developed and in pull requests.
- Runtime mode only where a person reviews the recorded healings afterwards.
- Not as a replacement for good locators: role and name first, as the locator order says.

### Advantages and disadvantages

| Advantages                                   | Disadvantages                                          |
| -------------------------------------------- | ------------------------------------------------------ |
| A broken locator comes with its likely fix   | A wrong healing can hide a real change if not reviewed |
| Works without any model; AI only breaks ties | Fingerprints must be recorded by earlier passing runs  |

### Common mistakes

1. Leaving runtime mode on and never reading the healing records.
2. Lowering the threshold until something always "heals".
3. Treating a healed test as a passing test in a release decision.

### Best practices

- Fix the page object from the suggested change, then the healing is no longer needed.
- Keep `HEAL_MODE=off` in a spec that tests the locator itself.

### Production recommendations

Report healings as their own count on the dashboard, review them weekly, and keep model calls local
or behind a provider with no data retention.

### Told three ways

- **To a junior engineer:** if a button's locator breaks, the healer suggests the new one; you paste it.
- **To a senior engineer:** fingerprint-based rule strategies with a threshold and margin, a model as
  tie-breaker only, suggest by default, never rewriting source.
- **In an interview:** "Healing is fingerprint-based. Four rule strategies propose candidates, and a
  candidate must be unique and score over the threshold. A local model only breaks ties, when AI is on.
  The default mode fails with a pasteable fix, so a person always reviews the change."

### Questions

- **Interview:** Why is `suggest` the default and not `runtime`?
  <details><summary>Answer</summary>A person reviews every change; a wrong healing cannot pass silently.</details>
- **Coding:** Turn healing off for one spec.
  <details><summary>Answer</summary>`test.use({ healMode: 'off' });`</details>
- **Scenario:** Runtime healing kept a nightly run green for a month. What is the risk?
  <details><summary>Answer</summary>Locators were never fixed, and a wrong healing may be testing the wrong element.</details>

## Concept: the execution lifecycle, end to end

### What it is

The **execution lifecycle** is everything that happens in one run, in order. It loads the config, runs the
setup projects, starts worker processes and runs each test with its fixtures. Then it retries failures,
writes reports, runs teardown and records history. On CI the suite is split into **shards** and merged afterwards.
**Quarantine** keeps known flaky tests out of the gate without deleting them.

### Why we need it

When something goes wrong (a skipped spec, a test that passes only on retry, a missing report) you find
the cause faster if you know which step it belongs to.

### Simple explanation

1. `pnpm test` runs `playwright test`, which loads `playwright.config.ts` and checks the environment.
2. Quarantined tests are left out of the browser projects (unless `AIQA_QUARANTINE=only` or `include`).
3. `setup` health-checks every demo target; `auth` saves a sign-in.
4. Workers start (four on CI); each gets its worker fixtures (`env`, `targetStatus`, sessions per role).
5. For each test: auto fixtures, then the fixtures it asks for, then `beforeEach`, the body, and clean-up.
6. A failed test is retried (twice on CI); a pass on retry is reported as flaky.
7. Reporters write their files; `cleanup` attaches target health and deletes the run's state.
8. On CI: each shard uploads a blob report, `merge-reports` combines them, and history is recorded.

### Analogy

An airport day: check-in (config), security (environment check), the weather report (health check).
Then boarding (workers and fixtures), the flights (tests), delays and rebooking (retries), the arrivals board
(reports), and cleaning the terminal at night (teardown).

### Diagram

```mermaid
flowchart TB
  A[pnpm test] --> B["config: loadEnv, projects, reporters, quarantine"]
  B --> C["setup: health check"] --> D["auth: saved sign-in"]
  D --> E["workers: env, targetStatus, roleState"]
  E --> F["each test: auto fixtures, fixtures, beforeEach, body, clean-up"]
  F --> G{passed?}
  G -- no, retries left --> F
  G -- yes, or out of retries --> H[reporters write]
  H --> I["cleanup: attach health, delete targets.json"]
  I --> J["CI: merge shards, record history, dashboard"]
```

### Real-world example

A team's suite skipped half its specs every Monday. The cause was step 7 missing: a file of target
statuses from Friday's outage was never cleared, so Monday's partial runs with `--no-deps` read it.
A teardown that deletes it, as here, fixed it.

### Enterprise and production example

Large suites run sharded across machines, with retries for evidence: a pass on retry is a flaky
signal, not a pass to forget. Known flaky tests are quarantined and run in a separate non-blocking job,
with history that tracks each test across runs.

### In this repository

- `playwright.config.ts`: `fullyParallel: true`, `retries` 2 on CI, `workers` 4 on CI, `timeout`
  30 s, `expect.timeout` 7 s, `forbidOnly` on CI, and the quarantine filter from `playwrightQuarantine('ui')`.
- `packages/shared/src/quarantine.ts`: tests listed in `quarantine.json` or tagged `@quarantine` leave
  the gate; `pnpm test:quarantine` runs only them, in a non-blocking job.
- `tests/setup/`: the health check, the saved sign-in and the teardown, as projects.
- `merge.config.ts` and the blob reporter: shards merged on CI before history.

### When to use it and when not to

- Retries on CI for evidence of flakiness; none on a laptop, so you see failures at once.
- Shards when one machine takes too long; not for a suite that runs in a few minutes.
- Quarantine for a known flaky test with an owner and a ticket; not for a test that fails every time.

### Advantages and disadvantages

| Advantages                                            | Disadvantages                                       |
| ----------------------------------------------------- | --------------------------------------------------- |
| Each step visible in the report; failures placed fast | Many moving parts for a beginner                    |
| Retries and quarantine keep the gate trustworthy      | Retries can hide flakiness if nobody reads the flag |

### Common mistakes

1. Reading a retry pass as a pass and never fixing the flaky test.
2. Running one project with `--no-deps` and forgetting set-up was skipped.
3. Leaving a test in quarantine with no owner.

### Best practices

- Look at "flaky" in the report after every CI run, not only "failed".
- Keep set-up in projects so it is part of the report.

### Production recommendations

Watch the run's duration, flaky rate and quarantine size as numbers on the dashboard. Each one rising is
a warning before the suite stops being trusted.

### Told three ways

- **To a junior engineer:** config, set-up, then your test with its fixtures, then reports and clean-up.
- **To a senior engineer:** validated config and quarantine filter, setup and teardown projects, worker
  and test fixtures, retries as flaky evidence, shards merged before history.
- **In an interview:** "A run validates config and drops quarantined tests. Setup projects check the sites
  and save a sign-in. Workers build their fixtures and run tests fully parallel, with two retries on CI.
  Teardown clears the run's state, and CI merges the three shards before recording history."

### Questions

- **Interview:** What does a pass on retry tell you?
  <details><summary>Answer</summary>The test is flaky: it needs fixing, even though the run passed.</details>
- **Coding:** Run only the quarantined UI tests.
  <details><summary>Answer</summary>`pnpm --filter @aiqa/playwright-framework test:quarantine`</details>
- **Scenario:** Specs skip with "target-down" though the site is up. What happened?
  <details><summary>Answer</summary>A stale `targets.json`, or the health check really failed this run; check the setup project in the report.</details>

## Exercises

1. Write the eight steps of a run from memory, then compare with this chapter.
2. Find each reporter's output folder after a local run.

## Hands-on lab

Run one journey with `AIQA_HISTORY=ui`, then `pnpm report:dashboard`, and find your run on the
dashboard. Then run it again with `HEAL_MODE=off` and compare the report's metadata.

## Mini project

Write a one-page "what to do when the run fails" guide for your team. Name which report to open for
each kind of failure: config, target down, locator, [assertion](../../glossary.md#assertion), timeout, flaky.

## Quiz

1. Which mode does healing use by default? <details><summary>Answer</summary>`suggest`.</details>
2. How many retries on CI? <details><summary>Answer</summary>Two.</details>
3. What does the cleanup project delete? <details><summary>Answer</summary>The run's `targets.json`.</details>

## Flashcards

| Front            | Back                                                 |
| ---------------- | ---------------------------------------------------- |
| History reporter | Stores runs in `.aiqa/history`; drives the dashboard |
| `HEAL_MODE`      | off, suggest (default), runtime                      |
| `HEAL_THRESHOLD` | Minimum score for a healed candidate (0.75)          |
| Blob report      | One shard's results, merged later                    |
| Quarantine       | Known flaky tests kept out of the gate               |

## Summary

One run feeds several reports, from the trace for one failure to the history for trends. The AI layer
heals broken locators by fingerprint, suggests by default and uses a model only to break ties. The
lifecycle runs config, set-up, workers and fixtures, retries, reports, teardown and, on CI, merged
history.

## Revision

In a week, explain the three heal modes and the eight steps of a run without notes.

## See also

- [The course index](README.md).
- [Self-healing and AI](../../05-self-healing-and-ai.md).
- `docs/architecture.md`, "How a test run is observed" and "The AI layer".
