# Playwright 6: running at scale

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Advanced
- **Prerequisites:** [Playwright 2: the runner](02-the-runner.md); [Playwright 3: fixtures, page objects and signing in](03-fixtures-page-objects-auth.md)
- **Learning objectives:** by the end you can
  - run tests in parallel safely, with workers, isolation, locks and shuffled order;
  - split a suite across machines with sharding, and merge the results into one report;
  - cover browsers, branded channels, emulated devices and real devices without copying tests.

## Concept: parallelism and workers

### What it is

[Playwright](../../glossary.md#playwright) runs tests in **worker** processes at the same time. Each worker has its own browser, and
each test gets a fresh browser context: its own cookies and storage, like a new private window.
`fullyParallel: true` lets tests inside one file run in parallel too.

### Why we need it

A suite of 600 tests at 10 seconds each takes 100 minutes one at a time, and about 12 minutes on eight
workers. Feedback in minutes keeps a team running the tests.

### Simple explanation

```ts
export default defineConfig({
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined, // undefined: half the CPU cores
});
```

Parallel tests must not share anything they change: an account, a cart, a file. When a resource
cannot take two writers, give those tests a **lock**: tests with the same lock name never run at the
same time, while everything else stays parallel. `--shuffle` runs tests in a random order and prints
the seed; a test that fails only when shuffled depends on another one.

### Analogy

Checkout lanes in a supermarket. Eight open lanes serve customers eight times as fast, as long as
each customer has their own basket. Two customers sharing one basket get in each other's way.

### Diagram

```mermaid
flowchart LR
  Q[Test queue] --> W1[Worker 1: browser, fresh context per test]
  Q --> W2[Worker 2]
  Q --> W3[Worker 3]
  Q --> W4[Worker 4]
  L["lock: shared-report-file"] -.-> W2
  L -.-> W4
```

### Real-world example

A team turned on parallel runs and 30 tests started failing. All 30 used the same test account and
emptied each other's carts. With one account per worker, all passed, in a quarter of the time.

### Enterprise and production example

Teams design tests for parallelism from the start: data per test and an account per worker. Locks
guard the few shared resources, and a shuffled run in [CI](../../glossary.md#ci) catches hidden order. `test.describe.serial` is
avoided because one failure skips the rest.

### In this repository

- The config sets `fullyParallel: true` and four workers in CI.
- [`tests/features/locks-and-shuffle.spec.ts`](../../../../packages/playwright-framework/tests/features/locks-and-shuffle.spec.ts)
  shows three writers that share a file with `{ lock: 'shared-report-file' }`, and explains `--shuffle`.
- `pnpm test:shuffle` runs Chromium in a random order and prints the seed; `pnpm test:shuffle 1234`
  replays it.
- `AGENTS.md` forbids `test.describe.serial` and `mode: 'serial'`, and says every test runs alone, in
  any order, in parallel.
- [Lab 05](../../../../packages/examples/labs/05-shared-state) shows two tests that share state.

### When to use it and when not to

- Run everything in parallel by default.
- Use a lock for a resource that truly allows one writer.
- Do not run serially to hide a dependency; remove the dependency.

### Advantages and disadvantages

| Advantages                                  | Disadvantages                                     |
| ------------------------------------------- | ------------------------------------------------- |
| Much faster feedback                        | Exposes every hidden dependency between tests     |
| Fresh context per test: isolated by default | More load on the app and the test machine at once |

### Common mistakes

1. One shared test account for all workers.
2. A module-level variable that one test writes and another reads (lab 05).
3. Too many workers for the machine, so every test slows down and times out.

### Best practices

- Create data per test, or per worker with the worker index in its name.
- Run a shuffled pass regularly.
- Measure: try 2, 4 and 8 workers and keep the fastest stable number.

### Production recommendations

Set a fixed worker count in CI that suits the size of the CI machine, and run a shuffled job on a
schedule. Fail the build on [flaky tests](../../glossary.md#flaky-test) on `main`; this [repository](../../glossary.md#repository) passes `--fail-on-flaky-tests` on pushes.

### Told three ways

- **To a junior engineer:** tests run side by side in workers; never let two tests share what they change.
- **To a senior engineer:** isolated contexts per test, data per worker, locks for the rare shared
  writer, shuffled runs to expose order, no serial mode.
- **In an interview:** "Tests run fully parallel in workers with a fresh context each. I give each
  worker its own data, use a test lock for a truly shared resource, and shuffle to find hidden order.
  Here AGENTS.md forbids serial mode and the locks spec shows the lock option."

### Questions

- **Interview:** What isolates one test from another?
  <details><summary>Answer</summary>A fresh browser context per test: its own cookies and storage.</details>
- **Coding:** Stop two tests that edit the same settings page from running together.
  <details><summary>Answer</summary>Give both `{ lock: 'settings-page' }` in their test details.</details>
- **Scenario:** A test passes in file order and fails with `--shuffle`. What does that tell you?
  <details><summary>Answer</summary>It depends on another test running first: find and remove that dependency.</details>

## Concept: sharding

### What it is

**Sharding** splits a suite across several machines: `--shard=1/3` runs the first third, `2/3` the
second, `3/3` the last. Each shard writes a **blob report**, and `merge-reports` turns the blobs into
one report.

### Why we need it

Workers are limited by one machine's cores. To go faster, split the suite across machines that run
at the same time. Without merging, you get one partial report per machine.

### Simple explanation

In CI, a matrix starts three jobs with `--shard=1/3`, `2/3` and `3/3`, each with the `blob` reporter.
A last job downloads the three blob folders and runs:

```bash
npx playwright merge-reports --reporter html ./all-blob-reports
```

With `fullyParallel: true`, Playwright splits by test, so shards come out even.

### Analogy

Marking exam papers. One teacher marks 300 papers in a day; three teachers each take 100 and finish
by lunch. At the end, the head teacher puts the three piles back into one class list.

### Diagram

```mermaid
flowchart LR
  S1["shard 1/3"] --> B1[blob 1]
  S2["shard 2/3"] --> B2[blob 2]
  S3["shard 3/3"] --> B3[blob 3]
  B1 & B2 & B3 --> M[merge-reports] --> R[one HTML report, one history entry]
```

### Real-world example

A 45-minute suite became 15 minutes on three shards. The merged report kept the team's habit of
opening one link per run.

### Enterprise and production example

Large suites shard across tens of machines or containers, often as Kubernetes Jobs, and merge the
results. They track the slowest shard, because the whole run waits for it.

### In this repository

- The CI job "[UI](../../glossary.md#ui) specs (shard N/3)" runs `--shard=${{ matrix.shard }}/3` with a matrix of three, and
  uploads a blob report and Allure results per shard.
- "Merge shard reports" runs `merge-reports --config merge.config.ts`, which adds the history reporter
  so "the three shards are recorded as one run".
- `pnpm k8s:up && pnpm k8s:test data` runs suites as Kubernetes Jobs ([CI, observability and Kubernetes](../../10-ci-and-platform.md)).

### When to use it and when not to

- Shard when one machine's workers are no longer enough.
- Do not shard a five-minute suite: start-up costs eat the gain.

### Advantages and disadvantages

| Advantages                              | Disadvantages                                     |
| --------------------------------------- | ------------------------------------------------- |
| Wall-clock time falls with each machine | Each shard pays install and browser start-up time |
| One merged report and history entry     | Needs artifact upload and a merge step            |

### Common mistakes

1. No blob reporter, so there is nothing to merge.
2. Uneven shards because tests in one file cannot run in parallel.
3. A merge step that runs only when all shards pass, so failures have no report.

### Best practices

- Run the merge job even when shards fail (`if: always()` or equivalent).
- Keep shard count so that each shard runs at least a few minutes.

### Production recommendations

Shard in CI with a matrix, merge into one report and history entry, and watch the slowest shard's
time. Pin the same Playwright version and browsers on every shard.

### Told three ways

- **To a junior engineer:** sharding splits the tests across several machines; a last step merges the reports.
- **To a senior engineer:** matrix shards with blob reports, a merge job that always runs, even shards
  through full parallelism.
- **In an interview:** "I shard with a CI matrix and --shard=N/M, write blob reports, and merge them into
  one [HTML report](../../glossary.md#html) and history entry. Here three UI shards merge with merge.config.ts, which records them
  as one run."

### Questions

- **Interview:** Why does the merge job need the blob reporter?
  <details><summary>Answer</summary>Blob reports keep the full results of each shard, which
  merge-reports combines.</details>
- **Coding:** Run the second of four shards.
  <details><summary>Answer</summary>`npx playwright test --shard=2/4`</details>
- **Scenario:** One shard always takes twice as long as the others. Why?
  <details><summary>Answer</summary>Files that cannot run in parallel, or a slow group of tests, land
  together; turn on full parallelism or split the slow file.</details>

## Concept: browsers, channels and devices

### What it is

Playwright drives three browser engines: **Chromium** (Chrome and Edge), **Firefox** and **WebKit**
(Safari's engine). A **channel** runs a branded browser installed on the machine, such as `chrome` or
`msedge`. **Device emulation** gives a context a phone's screen size, touch, user agent and pixel
ratio. Other emulation options set locale, time zone, location, colour scheme, offline mode and the clock.

### Why we need it

Users arrive on many browsers and phones. A [bug](../../glossary.md#bug) that only appears in Safari or on a narrow screen is
still a bug, and checking every combination by hand is impossible.

### Simple explanation

```ts
projects: ([
  { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  { name: 'mobile-safari', use: { ...devices['iPhone 14'] }, testMatch: '**/smoke/**' },
],
  // One test can change the context too:
  test.use({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark' }));
```

Emulation is not a real phone: for real hardware, run the same tests on a device grid.

### Analogy

A tailor's mannequins. You check the suit on mannequins of different sizes (emulation) before the
customer's fitting (a real device). The mannequins catch most problems cheaply; the fitting catches
the rest.

### Diagram

```mermaid
flowchart TB
  T[The same specs] --> E1[Chromium / chrome / msedge]
  T --> E2[Firefox]
  T --> E3[WebKit]
  T --> D[Emulated Pixel 7, iPhone 14]
  T --> G[Real devices and browsers on a cloud grid]
```

### Real-world example

A booking site showed dates as "12/03" to a British user who meant 12 March and saw 3 December. A test with
`locale: 'en-GB'` caught the next such change before release.

### Enterprise and production example

Teams run the full suite in one engine on every [pull request](../../glossary.md#pr), and the [smoke tests](../../glossary.md#smoke-test) in every engine and on
emulated phones. A nightly run covers real devices through BrowserStack, Sauce Labs or LambdaTest.
Browser servers (`playwright run-server`) let many runners share browsers in Kubernetes.

### In this repository

- Projects `chromium`, `firefox`, `webkit`, `mobile-chrome` (Pixel 7) and `mobile-safari` (iPhone 14);
  the mobile ones run only the smoke tests.
- CI jobs "Smoke in real chrome" and "Smoke in real msedge" use branded channels (`pnpm test:chrome`,
  `test:edge`).
- [`tests/features/emulation.spec.ts`](../../../../packages/playwright-framework/tests/features/emulation.spec.ts)
  covers location, locale and time zone, dark mode, offline mode and a frozen clock;
  `touch.spec.ts` covers touch.
- `AIQA_GRID=browserstack` or `lambdatest` adds the smoke and journeys on a vendor's grid
  ([cloud grids](../../../cloud-grids.md)); `PW_WS_ENDPOINT` runs browsers on a shared browser server.

### When to use it and when not to

- Every engine for the smoke tests; one engine for the full suite on each pull request.
- Emulation for layouts, touch, locale and offline states.
- Real devices on a schedule, for what emulation cannot show (performance, real keyboards, operating-system quirks).

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                    |
| --------------------------------------------- | ------------------------------------------------ |
| Three engines and many devices from one suite | Each project multiplies the run time             |
| Emulation is fast and free                    | Emulation is not a real device; grids cost money |

### Common mistakes

1. Running the full suite in every engine on every pull request, so feedback takes an hour.
2. Trusting emulation for real-device behaviour such as camera access or memory.
3. Hard-coded window sizes in tests instead of device settings in projects.

### Best practices

- Choose depth per engine by risk: everything in one, the critical paths in all.
- Keep device and locale settings in projects or `test.use`, not in test code.

### Production recommendations

Keep the browser matrix in the config, and run real devices nightly through a grid adapter. Keep grid
credentials in CI secrets only; this repository's grid adapter redacts keys from logs.

### Told three ways

- **To a junior engineer:** projects run the same tests in Chromium, Firefox, WebKit and on emulated phones.
- **To a senior engineer:** a risk-based matrix of engines, channels, emulated devices and real devices
  on a grid, with depth chosen per layer.
- **In an interview:** "Projects give me Chromium, Firefox and WebKit, branded Chrome and Edge, and
  emulated Pixel and iPhone, with only the smoke tests on mobile. Real devices run through a grid
  adapter here, switched on by AIQA_GRID."

### Questions

- **Interview:** Which engine does Safari use?
  <details><summary>Answer</summary>WebKit.</details>
- **Coding:** Run one spec as a German user in Berlin, in dark mode.
  <details><summary>Answer</summary>`test.use({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark' })`</details>
- **Scenario:** A layout bug appears only on real iPhones, not in emulation. What do you do?
  <details><summary>Answer</summary>Add the journey to the real-device grid run, and report the bug
  with the device and its [operating system](../../glossary.md#os) version.</details>

## Exercises

1. Work out the run time of your suite on 1, 4 and 8 workers, and on 3 shards of 4 workers.
2. Pick the browser and device matrix for a banking app, and say what runs on every pull request.

## Hands-on lab

Run `pnpm test:shuffle`, note the seed, and run it again with that seed. Then run the smoke tests on
`--project=mobile-safari` and compare the report with Chromium's.

## Mini project

Write two tests that would collide in parallel (both write the same file), prove it with
`--repeat-each=5 --workers=4`, then fix them with a lock and prove it again.

## Quiz

1. What does `fullyParallel` change? <details><summary>Answer</summary>Tests in one file can run in parallel too.</details>
2. How do shards end up in one report? <details><summary>Answer</summary>Blob reports, then `merge-reports`.</details>
3. What is a channel? <details><summary>Answer</summary>A branded browser on the machine, such as `chrome` or `msedge`.</details>

## Flashcards

| Front            | Back                                                |
| ---------------- | --------------------------------------------------- |
| Worker           | A process running tests with its own browser        |
| Test lock        | Same-named tests never run at the same time         |
| `--shuffle`      | Random order, with a seed to replay it              |
| `--shard=2/3`    | Run the second third of the suite                   |
| Device emulation | A phone's screen, touch and user agent in a context |

## Summary

Run fully parallel, with data per test or worker and locks for the rare shared writer. Shard across
machines and merge the blob reports. Cover the three engines, branded channels and emulated phones
from one suite, and real devices on a grid.

## Revision

In a week, explain from memory how three CI shards become one report.

## See also

- [Playwright 5: the network](05-the-network.md).
- Next: [Playwright 7: accessibility, visual, component and performance checks](07-quality-checks.md).
- [Cloud device and browser grids](../../../cloud-grids.md); [CI, observability and Kubernetes](../../10-ci-and-platform.md).
