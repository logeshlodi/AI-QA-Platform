# Testing types 2: performance, load and chaos

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Unit to end to end](01-functional-levels.md)
- **Learning objectives:** by the end you can
  - explain browser performance testing and its metrics (Web Vitals, page weight);
  - tell load, stress, spike, volume, soak and breakpoint tests apart, and read their pass rules;
  - explain chaos and resilience testing, and what "steady state" means.

Load and chaos tests here target only this [repository](../../glossary.md#repository)'s own order service and web app, never a public
demo site (AGENTS.md).

## Concept: browser performance testing

### What it is

**Performance testing** in the browser measures how fast a page feels for one user. Google's **Web
Vitals** are the usual measures. Largest Contentful Paint (LCP) is when the main content appears, and
Cumulative Layout Shift (CLS) is how much the page jumps. First Contentful Paint (FCP) and Time to First
Byte (TTFB) are the others. Page weight (bytes downloaded) and memory use matter too.

### Why we need it

A page can be functionally correct and still lose users by being slow or jumpy. These tests catch a page
that became slow after a change, before customers notice.

### Simple explanation

```ts
// Budgets at Google's "poor" thresholds: the test catches a page that became slow,
// not a slow internet connection to a public demo site.
const NOT_POOR = { lcp_ms: 4000, cls: 0.25, fcp_ms: 3000, ttfb_ms: 1800 };

test('the inventory page is not rated poor on any Core Web Vital', async ({ page }, testInfo) => {
  await observeWebVitals(page); // start listening before the page loads
  await page.goto('/inventory.html');
  const vitals = await collectWebVitals(page);
  await recordMetrics(testInfo, asMetrics(vitals), 'web-vitals'); // kept in the run history
  expect(overBudget(asMetrics(vitals), NOT_POOR)).toEqual([]); // the names of any metric over budget
});
```

```bash
pnpm test:perf   # Chromium only, one worker, so tests do not slow each other down
```

### Analogy

Timing how long a shop takes to open its doors and show the shelves to one customer, and whether the
shelves fall over as they walk in.

### Diagram

```mermaid
flowchart LR
  NAV[open the page] --> TTFB["TTFB: first byte"]
  TTFB --> FCP["FCP: first content"]
  FCP --> LCP["LCP: main content"]
  LCP --> CLS["CLS: did it jump?"]
  CLS --> B{"within budget?"}
  B -- no --> F["fail: name the metric"]
  B -- yes --> H["record in the run history; aiqa perf watches the trend"]
```

### Real-world example

A marketing script added to every page doubled LCP on mobile. Functional tests all passed. A Web Vitals
budget in [CI](../../glossary.md#ci) failed the [pull request](../../glossary.md#pr) that added it.

### Enterprise and production example

Teams set performance budgets per page, measure in CI on a throttled connection, record every value as a
trend, and also collect real users' Web Vitals in [production](../../glossary.md#production).

### In this repository

- `packages/playwright-framework/tests/performance`: Web Vitals, page weight, memory and throttled-network
  specs; the helpers are in `src/perf/`.
- They run in their own project only when asked (`PW_PERF=1`, set by `pnpm test:perf`), on Chromium with
  one worker; the config's comment says why.
- `tests/audits/lighthouse.spec.ts` runs Lighthouse audits in the `lighthouse` project.
- The run history keeps every value, and `aiqa perf` flags a metric that drifts from its usual level.

### When to use it and when not to

- Budgets on the pages that matter most, measured on every change.
- Trends over single values: one slow run is noise, a drift is a signal.
- Not as a load test: one user's speed says nothing about a thousand users.

### Advantages and disadvantages

| Advantages                         | Disadvantages                                      |
| ---------------------------------- | -------------------------------------------------- |
| Catches slow pages before users do | Noisy over the internet; budgets must allow for it |
| Cheap: a few page loads            | Lab numbers differ from real users' devices        |

### Common mistakes

1. Strict budgets on a public site over the internet, so tests flap.
2. Running performance specs in parallel with everything else.
3. One measurement, no trend.

### Best practices

- Separate project, one worker, Chromium.
- Record every value; alert on drift.

### Production recommendations

Combine lab measurements in CI with real-user monitoring, and set budgets from what users experience,
not from what the lab shows.

### Told three ways

- **To a junior engineer:** measure how fast a page shows its content and whether it jumps.
- **To a senior engineer:** Web Vitals and page weight in a dedicated one-worker project, "poor"
  thresholds as budgets on remote sites, trends in the run history.
- **In an interview:** "Our browser performance specs measure Web Vitals, page weight and memory in their
  own Chromium project with one worker. Budgets are Google's 'poor' thresholds, because the sites are
  remote. Every value goes into the run history, where drift is flagged."

### Questions

- **Interview:** What does CLS measure?
  <details><summary>Answer</summary>How much the page's layout shifts while it loads.</details>
- **Coding:** Run the performance specs.
  <details><summary>Answer</summary>`pnpm test:perf`</details>
- **Scenario:** A performance spec fails one run in five over the internet. What do you change?
  <details><summary>Answer</summary>Budget at "poor" thresholds and watch the trend instead of single values.</details>

## Concept: load, stress, spike, volume, soak and breakpoint

### What it is

These tests send many users' worth of traffic to a service. They differ in shape and in the question they
answer:

| Type       | Shape                            | Question                                          |
| ---------- | -------------------------------- | ------------------------------------------------- |
| Load       | expected busy-hour traffic, held | does it meet its objectives on a normal busy day? |
| Stress     | well past expected traffic       | does it stay correct when overloaded?             |
| Spike      | a sudden jump, then back         | does it survive a burst and recover?              |
| Volume     | a large amount of data           | is it still fast with a million orders stored?    |
| Soak       | normal traffic for hours         | does it leak memory or slowly drift?              |
| Breakpoint | rising until it breaks           | how much can it take?                             |

Each run has **thresholds**: pass rules on latency percentiles (p95) and error rates, and here on
correctness (no lost orders).

### Why we need it

A service that works for one user can fall over at fifty, lose orders under load, or leak memory over a
night. These tests find the limits and the failures before real traffic does.

### Simple explanation

```js
// packages/load-tests/scripts/order-flow.js, two of the profiles.
// Expected busy-hour traffic: ramp to 20 orders a second, hold, ramp down.
load: { scenarios: mix(arrival(20, ...)), thresholds: { ...CORRECT, ...E2E, ...sloThresholds(ALL) } },
// Past expected traffic, to 150 orders a second: gated on correctness only (lost_orders = 0).
stress: { ... },
```

```bash
pnpm perf:load --list   # the profiles
pnpm perf:load spike    # one of them, against the local order service
```

### Analogy

A bridge inspection: normal rush-hour traffic (load), every lorry in the county at once (stress) and a
marathon crossing at once (spike). Then the bridge loaded with parked trucks (volume), a month of normal use
(soak), and adding weight until it bends (breakpoint).

### Diagram

```mermaid
flowchart LR
  subgraph shapes [arrival rate over time]
    L["load: ramp, hold"]
    S["stress: far past expected"]
    SP["spike: 2, then 20, then 2"]
    SO["soak: steady for 2 hours"]
    BP["breakpoint: +10 every 30 s until it breaks"]
  end
  shapes --> T{"thresholds: p95, errors, lost_orders = 0"}
  T --> R[pass or fail on its own]
```

### Real-world example

A service passed its load test on a fresh database. In production, with two years of orders, a customer's
order history took eight seconds: a missing index. A volume test with a million orders found it.

### Enterprise and production example

Teams model traffic from production numbers and run a short load profile on every pull request and longer ones
nightly or weekly. They keep thresholds tied to the service's objectives (SLOs), so a run passes or fails
on its own.

### In this repository

- `packages/load-tests`: k6 profiles [smoke](../../glossary.md#smoke-test), pr, load, stress, spike, soak, breakpoint, volume and deps
  (Kafka and Postgres stopped during the run), against the order service only.
- Thresholds include correctness: an accepted order that never reaches the database counts as lost, and
  `lost_orders` must be 0.
- The soak compares the first and last 15 minutes and the service's memory; the breakpoint records the
  highest rate still within objectives.
- `docs/load-testing.md` explains the workload model, objectives and error budget, capacity planning, and
  the same scenario in k6, JMeter, Gatling and Locust (`packages/load-tests/compare`).
- CI runs a short profile in `ci.yml#load`; `performance.yml` and the weekly Kubernetes run do the long ones.

### When to use it and when not to

- A short load profile on every change to a service.
- Stress, spike, soak and breakpoint before releases or capacity decisions.
- Never against a site that is not yours.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                     |
| --------------------------------------------- | ------------------------------------------------- |
| Limits and failures found before real traffic | Needs an environment like production to mean much |
| Thresholds make a run pass or fail by itself  | Long profiles (soak) take hours                   |

### Common mistakes

1. Gating only on latency, so lost orders under stress go unnoticed.
2. Load testing a public demo site.
3. No duration or iteration cap.

### Best practices

- Name the shape and arrival rate in the script.
- Check correctness, not just speed.

### Production recommendations

Base profiles on real traffic, tie thresholds to SLOs, and rerun capacity tests after every big change.

### Told three ways

- **To a junior engineer:** send lots of traffic in different shapes and check the service copes.
- **To a senior engineer:** arrival-rate k6 profiles from smoke to soak and breakpoint, SLO thresholds,
  correctness gates (no lost orders), our own services only.
- **In an interview:** "Our k6 profiles cover smoke, pull request, load, stress, spike, volume, soak,
  breakpoint and dependency failure, all against our own order service. Every profile gates on
  correctness: lost orders must be zero. Latency is gated where the shape expects objectives to hold."

### Questions

- **Interview:** Stress or spike?
  <details><summary>Answer</summary>Stress is sustained overload; spike is a sudden burst and the recovery after it.</details>
- **Coding:** List the load profiles.
  <details><summary>Answer</summary>`pnpm perf:load --list`</details>
- **Scenario:** Order history is fast in tests and slow in production. Which test finds it?
  <details><summary>Answer</summary>A volume test with production-sized data.</details>

## Concept: chaos and resilience testing

### What it is

**Chaos testing** breaks parts of a running system on purpose: it kills a pod, adds network delay or stops a
database. Then it checks that the system keeps its **steady state**: the business rules that must always
hold. **Resilience testing** injects faults between a service and its dependencies to check timeouts,
retries and error handling.

### Why we need it

Production fails in ways tests on a healthy system never see: a broker restarts, a network link slows,
a database goes away for a minute. Finding out what happens then, on purpose, is cheaper than finding out
at 3 a.m.

### Simple explanation

```text
steady state (checked after each fault):
  - every accepted order decided and confirmed exactly once
  - the product's stock equals what the confirmed orders left
  - the order service healthy again within two minutes

experiments (pnpm k8s:chaos):
  service-pod-killed   the order-service pod deleted a third of the way in
  kafka-killed         the Kafka broker's pod deleted a third of the way in
  network-delay        200 ms (± 50 ms) on every packet the order service sends
  network-loss         10 % of those packets dropped
```

### Analogy

A fire drill: you set off the alarm on purpose, on a normal day, and check everyone gets out, rather than
finding the blocked exit during a real fire.

### Diagram

```mermaid
flowchart LR
  ORD[orders arriving] --> SYS[running stack]
  FAULT["fault: kill a pod, delay, drop packets"] --> SYS
  SYS --> CHK{"steady state holds?"}
  CHK -- yes --> NEXT[next experiment]
  CHK -- no --> BUG["a resilience bug, with the run's record"]
```

### Real-world example

The chaos run in this repository killed the Kafka broker's pod and lost 7 of 300 orders: published but
not yet consumed, because the broker's log lived in the pod. Moving the log to a persistent volume made
the next run lose none. The comment in `templates/kafka.yaml` records it.

### Enterprise and production example

Teams start chaos experiments in test environments with a clear steady-state check. Then they run small,
controlled ones in production with a way to stop at once, and fix every finding before widening.

### In this repository

- `scripts/k8s-chaos.mjs` (`pnpm k8s:chaos`): the four experiments above on the Kubernetes stack, with
  network faults through `tc netem` in an ephemeral container, no chaos operator; each run writes a record.
- `packages/data-framework/tests/faults/dependency-faults.spec.ts`: resilience specs that slow or cut the
  order service's connections to Postgres and MongoDB through Toxiproxy, in CI's `data` job.
- The `deps` load profile stops Kafka and then Postgres during a run: refusals are allowed while they are
  down, a lost accepted order is not.
- `scripts/k8s-scale.mjs` checks scaling in and out under load loses nothing.

### When to use it and when not to

- Chaos and fault tests for any system that must keep data correct through failures.
- A written steady state before the first experiment.
- Not in production before the same experiment passes in test.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                                      |
| ---------------------------------------------- | -------------------------------------------------- |
| Finds the failures healthy-system tests cannot | Needs a realistic environment and careful clean-up |
| Turns "what if" into a measured answer         | Results vary run to run; repeat before concluding  |

### Common mistakes

1. Breaking things without a steady-state check, so nothing is learned.
2. Leaving a fault in place after a failed run.
3. Chaos in production first.

### Best practices

- Remove every fault at the end, whatever happened.
- Record each run's faults and results.

### Production recommendations

Write the steady state as [automated](../../glossary.md#automation) checks, run experiments regularly, and treat every steady-state
breach as a [bug](../../glossary.md#bug) with an owner.

### Told three ways

- **To a junior engineer:** break something on purpose and check nothing important breaks with it.
- **To a senior engineer:** steady-state checks on orders and stock, pod kills and netem faults on the
  cluster, Toxiproxy faults in CI, scaling under load.
- **In an interview:** "Our chaos run kills the order-service and Kafka pods and adds delay and packet loss
  while orders arrive. After each fault it checks every order is confirmed exactly once and stock adds up.
  It once lost 7 of 300 orders when Kafka's log was in the pod; a persistent volume fixed that."

### Questions

- **Interview:** What is a steady state?
  <details><summary>Answer</summary>The business rules that must hold whatever fails, checked after each fault.</details>
- **Coding:** Run only the network experiments.
  <details><summary>Answer</summary>`pnpm k8s:chaos --only network-delay,network-loss`</details>
- **Scenario:** Killing the broker loses orders. What do you check?
  <details><summary>Answer</summary>Where the broker keeps its log: in the pod, or on a persistent volume.</details>

## Exercises

1. For each load profile, write the question it answers in one sentence.
2. Write a steady state for a system you know.

## Hands-on lab

Start the stack (`pnpm stack:up`), run `pnpm perf:load smoke`, and read the summary's thresholds. Stop the
stack with `pnpm stack:down`.

## Mini project

Write a k6 script for one endpoint of the order service with a load shape, two thresholds and a `check()`
per response, following `packages/load-tests`.

## Quiz

1. Which Web Vital measures when the main content appears? <details><summary>Answer</summary>LCP.</details>
2. Which profile finds a memory leak? <details><summary>Answer</summary>Soak.</details>
3. What must `lost_orders` be? <details><summary>Answer</summary>0.</details>

## Flashcards

| Front        | Back                                         |
| ------------ | -------------------------------------------- |
| LCP          | When the main content appears                |
| Spike test   | A sudden burst, then recovery                |
| Soak test    | Normal traffic for hours: leaks and drift    |
| Breakpoint   | Rising load until it breaks                  |
| Steady state | The rules that must hold through any failure |

## Summary

Browser performance tests measure one user's experience against budgets and trends. Load tests in
different shapes find limits, with thresholds that include correctness. Chaos and fault tests break parts
on purpose and check the steady state holds.

## Revision

In a week, draw the six load shapes from memory and say what each answers.

## See also

- Next in the course: Testing types 3, accessibility, security, visual, mobile and cross-browser.
- `docs/load-testing.md`.
