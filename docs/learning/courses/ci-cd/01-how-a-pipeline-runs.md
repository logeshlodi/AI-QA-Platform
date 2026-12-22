# CI/CD 1: how a pipeline runs

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Beginner to intermediate
- **Prerequisites:** [Git and GitHub](../../level-0/07-git-and-github.md)
- **Learning objectives:** by the end you can
  - name the parts of a pipeline (trigger, workflow, job, step, [runner](../../glossary.md#runner)) and follow one run's lifecycle;
  - split a suite across machines with a matrix, and merge the results;
  - speed a pipeline up with caching, keep its results as artefacts, and pass secrets safely.

The examples come from `.github/workflows/ci.yml`, this [repository](../../glossary.md#repository)'s main pipeline. The next chapter
compares [GitHub](../../glossary.md#github) Actions with Azure DevOps, Jenkins and GitLab, which run the same suites here.

## Concept: workflows, jobs, steps and runners

### What it is

**[Continuous integration](../../glossary.md#ci)** (CI) runs the checks on every change, automatically. **[Continuous delivery](../../glossary.md#cd)**
(CD) takes a change that passed and gets it ready to release. A **pipeline** (GitHub calls it a
**workflow**) is the file describing this. A **trigger** says when it runs; **jobs** are its parts;
each job has **steps** (commands) and runs on a **runner**, a fresh machine. Jobs run in parallel unless
one `needs` another.

### Why we need it

People forget to run the tests, and "it works on my machine" hides missing files and settings. A
pipeline runs the same checks the same way for every change, on a clean machine, and blocks the merge
when one fails.

### Simple explanation

```yaml
name: CI
on: # triggers
  push: { branches: [main] }
  pull_request:
  schedule: [{ cron: '30 1 * * *' }] # nightly
concurrency: { group: 'ci-${{ github.ref }}', cancel-in-progress: true } # a new push cancels the old run
permissions: { contents: read } # read-only by default

jobs:
  quality: # a job
    runs-on: ubuntu-latest # its runner
    timeout-minutes: 15
    steps: # its steps, in order
      - uses: actions/checkout@v7 # a ready-made action
      - uses: ./.github/actions/setup
      - run: pnpm typecheck # a command
      - run: pnpm lint
  ui:
    needs: quality # waits for quality, and is skipped if it fails
    runs-on: ubuntu-latest
    steps: […]
```

### Analogy

A car factory line: the trigger is an order arriving, jobs are stations and steps are the tasks at each
station. The runner is a clean workbench that is thrown away after each car.

### Diagram

```mermaid
sequenceDiagram
  participant Dev as You
  participant GH as GitHub
  participant R as Runner (fresh machine)
  Dev->>GH: push or open a pull request
  GH->>GH: trigger matches: queue the workflow
  GH->>R: start job "quality"
  R->>R: checkout, setup, typecheck, lint, unit tests
  R-->>GH: job result
  GH->>R: start the jobs that need it (ui, api, ...)
  R-->>GH: results, artefacts, annotations
  GH-->>Dev: checks on the pull request, merge allowed or blocked
```

### Real-world example

A team ran tests only before releases. A month of changes broke forty tests at once, and nobody knew
which change caused which failure. Running CI on every [pull request](../../glossary.md#pr) made each failure belong to one
small change.

### Enterprise and production example

Teams have a fast gate first (types, lint, [unit tests](../../glossary.md#unit-test) in a few minutes), then the slower suites in
parallel, and branch protection that makes the important checks required. Pipelines are read-only by
default, and jobs that publish get only the permission they need.

### In this repository

- `.github/workflows/ci.yml`: triggers on pushes to main, pull requests, a nightly schedule and by
  hand; `concurrency` cancels a superseded run; `permissions: { contents: read }`.
- The `quality` job (type-check, lint, the learning checks, unit tests) is the gate: most other jobs
  have `needs: quality`.
- `.github/actions/setup/action.yml` is a composite action: Node from `.nvmrc`, pnpm, a frozen install
  and, when asked, [Playwright](../../glossary.md#playwright) browsers. Every job reuses it.

### When to use it and when not to

- CI for every repository with tests, from the first day.
- A separate scheduled workflow for slow or external checks (live sites, long load tests).
- Not a pipeline step that needs a person to click something; that belongs in a release process.

### Advantages and disadvantages

| Advantages                                       | Disadvantages                                                                 |
| ------------------------------------------------ | ----------------------------------------------------------------------------- |
| Every change checked the same way, automatically | Runner minutes cost money or time                                             |
| Failures belong to one small change              | A [flaky](../../glossary.md#flaky-test) pipeline teaches people to ignore red |

### Common mistakes

1. One giant job, so a lint error is found after twenty minutes of [UI](../../glossary.md#ui) tests.
2. No `timeout-minutes`, so a hung job runs for six hours.
3. Write permissions for every job "just in case".

### Best practices

- Fast checks first, in their own job; slow suites `needs` them.
- Reuse set-up in a composite action or template.

### Production recommendations

Make the gate jobs required in branch protection, give every job a timeout, and watch the pipeline's
duration: past about fifteen minutes, people stop waiting for it.

### Told three ways

- **To a junior engineer:** a pipeline runs your checks on every push, on a clean machine.
- **To a senior engineer:** triggers, a fast gate job, parallel suites behind `needs`, concurrency
  cancellation, least-privilege permissions, a composite set-up action.
- **In an interview:** "Our CI runs on pull requests, main and nightly. A quality job type-checks,
  lints and runs unit tests first, and the suites need it. A newer push cancels the older run, the
  workflow is read-only, and every job shares one composite set-up action."

### Questions

- **Interview:** What does `needs:` do?
  <details><summary>Answer</summary>Makes a job wait for another, and skips it if that one fails.</details>
- **Coding:** Run a workflow every night at 01:30 UTC (Coordinated Universal Time).
  <details><summary>Answer</summary>`on: { schedule: [{ cron: '30 1 * * *' }] }`</details>
- **Scenario:** Pushing twice quickly runs two full pipelines. Fix it.
  <details><summary>Answer</summary>`concurrency` with `cancel-in-progress: true`, grouped by branch.</details>

## Concept: matrix builds and sharding

### What it is

A **matrix** runs one job several times with different values: browsers, [operating systems](../../glossary.md#os), Node
versions, or shard numbers. **Sharding** splits one test suite into parts that run on different
machines at the same time; Playwright's `--shard=1/3` runs the first third. The parts' reports are then
merged into one.

### Why we need it

A UI suite that takes thirty minutes on one machine takes about ten on three. A matrix also checks
combinations (each browser, each OS) without copying the job.

### Simple explanation

```yaml
ui:
  name: UI specs (shard ${{ matrix.shard }}/3)
  strategy:
    fail-fast: false # let every shard finish, so you see all failures
    matrix: { shard: [1, 2, 3] } # three copies of this job
  steps:
    - run: pnpm --filter @aiqa/playwright-framework exec playwright test --shard=${{ matrix.shard }}/3
    - uses: actions/upload-artifact@v7
      if: always() # even when tests failed
      with: { name: 'blob-report-${{ matrix.shard }}', path: packages/playwright-framework/blob-report }

report:
  needs: ui
  steps:
    - uses: actions/download-artifact@v8
      with: { path: all-blob-reports, pattern: blob-report-*, merge-multiple: true }
    - run: pnpm --filter @aiqa/playwright-framework exec playwright merge-reports --config merge.config.ts ../../all-blob-reports
```

### Analogy

Three checkout lanes instead of one: the queue moves three times as fast, and the manager adds up the
three tills at the end of the day.

### Diagram

```mermaid
flowchart LR
  Q[quality] --> S1["ui shard 1/3"]
  Q --> S2["ui shard 2/3"]
  Q --> S3["ui shard 3/3"]
  S1 --> B1[blob-report-1]
  S2 --> B2[blob-report-2]
  S3 --> B3[blob-report-3]
  B1 --> M["report: merge-reports"]
  B2 --> M
  B3 --> M
  M --> H["one HTML report, history recorded once"]
```

### Real-world example

A team sharded their suite but kept `fail-fast` on. One shard failed in two minutes and cancelled the
others, so every run showed only a third of the failures. `fail-fast: false` showed all of them.

### Enterprise and production example

Teams shard by test count or by duration. They run the browser matrix nightly rather than on every pull
request when it is costly, and always merge shard reports so dashboards count each run once.

### In this repository

- The `ui` job in `ci.yml`: `matrix: { shard: [1, 2, 3] }`, `fail-fast: false`, one blob report per shard.
- The `report` job merges them with `merge.config.ts`, which also records history once. It runs only when
  the shards ran, so an earlier gate failure does not add a second, misleading failure.
- On pushes to main, `--fail-on-flaky-tests` fails the run when a test passed only on retry.

### When to use it and when not to

- Shards when a suite takes more than about ten minutes on one machine.
- A matrix for combinations that really differ (browsers, operating systems).
- Not dozens of tiny shards: each pays for its own set-up.

### Advantages and disadvantages

| Advantages                                | Disadvantages                                        |
| ----------------------------------------- | ---------------------------------------------------- |
| Much shorter wall-clock time              | More runner minutes in total (set-up per shard)      |
| Combinations checked without copying jobs | Reports must be merged; one shard can be the slowest |

### Common mistakes

1. `fail-fast: true` on test shards.
2. Uploading reports only when the job passed (`if: always()` is missing).
3. Recording history from each shard separately.

### Best practices

- Name the job with the matrix value, so the checks list says which shard failed.
- Keep tests independent; sharding moves them between machines.

### Production recommendations

Measure each shard's duration and rebalance when one is much slower. Count total runner minutes, not
only wall-clock time.

### Told three ways

- **To a junior engineer:** a matrix runs the same job several times, for example once per shard.
- **To a senior engineer:** a shard matrix without fail-fast, blob reports uploaded always, a merge job
  that records history once.
- **In an interview:** "The UI suite runs as a three-shard matrix with fail-fast off. Each shard
  uploads a blob report, even on failure. A report job merges them into one [HTML report](../../glossary.md#html) and records
  history from the merged result."

### Questions

- **Interview:** Why `fail-fast: false` for test shards?
  <details><summary>Answer</summary>So every shard finishes and you see all the failures, not a third of them.</details>
- **Coding:** Run the second of four shards.
  <details><summary>Answer</summary>`playwright test --shard=2/4`</details>
- **Scenario:** A sharded run's report shows only one shard's tests. What is missing?
  <details><summary>Answer</summary>The merge step: download every blob report and run `merge-reports`.</details>

## Concept: caching, artefacts and secrets

### What it is

A **cache** keeps files between runs (installed packages, downloaded browsers) under a key, and restores
them when the key matches. An **artefact** is a file a run keeps for people or later jobs: a report, a
[trace](../../glossary.md#trace), screenshots. A **secret** is a value the pipeline needs but nobody should see: a token, a webhook
address. The CI system stores it and hides it in logs.

### Why we need it

Installing packages and browsers can take longer than the tests. Without artefacts, a failure on CI
leaves nothing to look at. Without secrets, tokens end up in the repository.

### Simple explanation

```yaml
# Cache the browsers for this Playwright version: a new version gets a new key, a fresh download.
- uses: actions/cache@v6
  with:
    path: ~/.cache/ms-playwright
    key: playwright-${{ runner.os }}-${{ steps.pw.outputs.version }}-${{ inputs.browsers }}

# Keep the report even when tests failed, for three days.
- uses: actions/upload-artifact@v7
  if: always()
  with: { name: allure-results-1, path: packages/playwright-framework/allure-results, retention-days: 3 }

# A secret, passed to one step as an environment variable; GitHub masks it in the log.
- run: pnpm aiqa notify
  env:
    SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
```

### Analogy

A cache is the pantry: buy flour once, use it all week, buy fresh when the recipe changes. An artefact
is the photo of the finished dish. A secret is the safe's combination: used, never written on the wall.

### Diagram

```mermaid
flowchart TB
  K{"cache key matches? (lockfile, Playwright version)"}
  K -- yes --> RS[restore: seconds]
  K -- no --> DL[download and install: minutes] --> SV[save under the new key]
  RS --> T[run tests]
  SV --> T
  T --> AR["upload artefacts: reports, traces (always)"]
  SEC[(secret store)] -- masked env var --> T
```

### Real-world example

A team cached `node_modules` with a fixed key. A dependency update kept restoring the old packages, and
tests passed on CI with code that failed for everyone else. Keying the cache on the lockfile fixed it.

### Enterprise and production example

Teams cache package stores and browsers keyed on the lockfile and tool versions, and keep artefacts for days
rather than months. They pull secrets from a vault or the CI system's store, scoped to the jobs that need
them. Secret scanning (gitleaks here) stops a secret being committed at all.

### In this repository

- `.github/actions/setup/action.yml`: `setup-node` with `cache: pnpm`, and a browser cache keyed on the
  runner's OS, the Playwright version from the lockfile and the browser list.
- `ci.yml` uploads blob reports and Allure results with `if: always()` and `retention-days: 3`.
- Secrets such as `SLACK_WEBHOOK_URL` are passed only to the steps that send notifications; every
  other step runs without secrets. `.env.example` lists every variable with a fake value.
- The required gitleaks check scans each pull request for committed secrets.

### When to use it and when not to

- Cache what is slow to fetch and keyed by what changes it.
- Artefacts for anything a person needs to debug a failure.
- Secrets only in the steps that use them; never in a cache, an artefact or a log.

### Advantages and disadvantages

| Advantages                     | Disadvantages                                              |
| ------------------------------ | ---------------------------------------------------------- |
| Minutes saved on every run     | A wrong key serves stale files                             |
| Evidence of every failure kept | Artefacts cost storage; screenshots can hold personal data |

### Common mistakes

1. A cache key that never changes.
2. `if: always()` missing on the report upload.
3. `echo $TOKEN` to debug, or a secret written into a report.

### Best practices

- Key caches on the lockfile and tool versions.
- Short retention for artefacts; long-term trends go in a history store.

### Production recommendations

Rotate secrets, use short-lived tokens where the CI system offers them (OpenID Connect), and review
which jobs receive each secret whenever a workflow changes.

### Told three ways

- **To a junior engineer:** caches save time, artefacts keep evidence, secrets stay hidden.
- **To a senior engineer:** lockfile- and version-keyed caches, always-uploaded short-lived artefacts,
  secrets scoped per step, secret scanning on every pull request.
- **In an interview:** "Our set-up action caches the pnpm store and the browsers, keyed on the
  Playwright version from the lockfile. Reports upload even on failure and are kept three days. Webhook
  secrets reach only the notify steps, and gitleaks blocks committed secrets."

### Questions

- **Interview:** Why key the browser cache on the Playwright version?
  <details><summary>Answer</summary>Each Playwright version needs its own browser builds; a new version must download fresh ones.</details>
- **Coding:** Upload `test-results/` even when tests fail.
  <details><summary>Answer</summary>`uses: actions/upload-artifact@v7` with `if: always()` and `path: test-results/`.</details>
- **Scenario:** A token appears in a CI log. What do you do?
  <details><summary>Answer</summary>Revoke and rotate it, remove the step that printed it, and pass it only as a masked secret.</details>

## Exercises

1. Draw the job graph of `ci.yml` from its `needs:` lines.
2. Find every `if: always()` in `ci.yml` and say why each is there.

## Hands-on lab

Open the Actions tab of the repository on GitHub and pick a pull request's run. Find the quality job,
the three UI shards, the merged report artefact, and the time spent restoring the browser cache.

## Mini project

Write a small workflow for a new repository with a quality job, a two-browser matrix behind it, a
browser cache and an always-uploaded report.

## Quiz

1. What is a runner? <details><summary>Answer</summary>The machine a job runs on, fresh for each job.</details>
2. What does a shard matrix need afterwards? <details><summary>Answer</summary>A job that merges the reports.</details>
3. Where does a secret live? <details><summary>Answer</summary>In the CI system's secret store, passed as a masked variable.</details>

## Flashcards

| Front     | Back                                               |
| --------- | -------------------------------------------------- |
| Trigger   | When a pipeline runs: push, pull request, schedule |
| `needs:`  | Run after another job, skip if it failed           |
| Matrix    | One job, several values, several copies            |
| Cache key | What decides whether cached files are reused       |
| Artefact  | A file a run keeps: report, trace                  |

## Summary

A pipeline is triggered by a change, runs jobs of steps on fresh runners, and blocks a merge when a
check fails. A matrix shards the suite across machines, and a merge job puts the reports back together.
Caches save minutes, artefacts keep evidence, and secrets stay in the CI system's store.

## Revision

In a week, explain from memory what happens between `git push` and a green check.

## See also

- Next in the course: CI/CD 2, four CI systems compared.
- [CI and the platform](../../10-ci-and-platform.md).
