# Performance

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Testing types 2: performance, load and chaos](courses/testing-types/02-performance-load-chaos.md)
- **Learning objectives:** by the end you can
  - choose between a fixed budget and a trend for a given number;
  - explain why a fixed pace of new requests is more honest than a fixed number of users;
  - tell a slow service from a slow load test.

This guide shows what to measure in a browser and how to load-test a service end to end. The
browser code is in `packages/playwright-framework/src/perf/` and `tests/performance/`. The load tests
are in `packages/load-tests/`.

## In the browser

| Spec                  | The point                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web-vitals.spec.ts`  | Five timings with Google's `web-vitals` library, on three pages. They are: main content shown, layout jumps, reply to input, first paint and first byte |
| `page-weight.spec.ts` | Requests and bytes from Resource Timing, against a budget (counts and bytes are stable; timings are not)                                                |
| `throttled.spec.ts`   | A slow phone connection and [CPU](glossary.md#cpu) through the DevTools Protocol, with its own budget                                                   |
| `memory.spec.ts`      | Garbage-collected [JS](glossary.md#javascript) heap after repeated add and delete: steady means no leak                                                 |

Budgets are set at Google's "poor" thresholds, not "good": the specs run against public sites over the
internet, so a slow connection must not fail them. The trend catches drift instead: `pnpm aiqa perf`
compares each number with the median of its previous runs and needs three earlier runs before it calls
anything a regression. `PERF_TRACE=1` records a Chrome performance [trace](glossary.md#trace) for a closer look.

## Under load

`packages/load-tests/scripts/order-flow.js` (k6) places orders over [HTTP](glossary.md#http) and times each one end to end:
from `POST /orders` until `GET /orders/:id` says confirmed, through Kafka, Postgres and MongoDB.

| Profile  | Shape                               | Question it answers             |
| -------- | ----------------------------------- | ------------------------------- |
| `smoke`  | 2 orders a second for 30 seconds    | Is everything wired up?         |
| `load`   | Ramp to 20 a second, hold 2 minutes | Does it hold the expected load? |
| `stress` | Keep climbing to 150 a second       | Where does it break, and how?   |

k6 uses an **arrival-rate** executor: new orders start at a fixed pace whatever the response times are,
as real customers do. A fixed number of looping users slows down with the system and hides how bad it
gets.

## The story worth telling in an interview

The first stress run showed far fewer confirmed orders a second than requested. Part of that was the load test itself, which polled too hard. Once that was fixed, the honest baseline was about 99 a second. The service handled one Kafka message at a time. Processing the three partitions in parallel, each in
order, raised throughput to what the stress test asked for. It also caused a deadlock between two orders that locked the same products in opposite orders. The fix locks products in one fixed order, with a retry as backstop, and `flows/concurrency.spec.ts` keeps it fixed. Details in `docs/STATUS.md` and [ADR](glossary.md#adr) 0008.

## Concept: budgets and trends

### What it is

A budget is a fixed limit, such as "at most 500 kilobytes of scripts". A trend compares a number
with its own recent past, such as "20% slower than the usual run".

### Why we need it

Timings vary from run to run. A tight limit on a noisy number fails at random, and people learn to
ignore it. A loose limit misses a slow decline. The two methods cover each other's weakness.

### Simple explanation

Put budgets on numbers that hardly change by chance: request counts and bytes. Put trends on
numbers that wobble: load times. For a trend, compare with the median of earlier runs, and wait
until there are enough of them.

### Analogy

Weighing yourself. A single morning tells you little; the line over a month tells you a lot. A
lift, though, has a hard limit on its plate. The comparison stops at control: nobody chooses a
lift's limit to suit the passengers.

### Diagram

```mermaid
flowchart TD
  M[A measured number] --> Q{Does it vary by chance?}
  Q -->|hardly: bytes, requests| B[Budget: fail above the limit]
  Q -->|yes: timings| T[Trend: compare with the usual run]
  T --> E{Enough earlier runs?}
  E -->|no| R[Only record it]
  E -->|yes| C[Warn on a clear change]
```

### Real-world example

Suppose a news site adds one small script each month. No single change is slow. After a year the
page takes twice as long, and only a trend or a byte budget would have said so.

### Enterprise and production example

Large sites give each team a share of the page budget. A change that goes over needs a decision:
remove something, or raise the limit on purpose, in the open.

### In this repository

- [`page-weight.spec.ts`](../../packages/playwright-framework/tests/performance/page-weight.spec.ts) holds bytes and requests to a budget.
- [`web-vitals.spec.ts`](../../packages/playwright-framework/tests/performance/web-vitals.spec.ts) records timings with wide limits.
- `pnpm aiqa perf` compares each number with the median of its earlier runs and needs three of them.

### When to use it and when not to

- Use a budget for sizes and counts.
- Use a trend for every timing.
- Do not use a tight time limit on a public site you do not control.

### Advantages and disadvantages

| Advantages                     | Disadvantages                             |
| ------------------------------ | ----------------------------------------- |
| Budgets give a clear yes or no | A limit needs someone to defend it        |
| Trends catch slow decline      | Trends need history before they can speak |

### Common mistakes

1. Failing a build on one slow run.
2. Raising the budget every time it is passed, with no discussion.
3. Comparing runs from two different machines.

### Best practices

- Record every run, including the good ones.
- Compare with a median, which one odd run cannot move much.
- Keep one machine for the numbers you compare.

### Production recommendations

Let budgets block a merge and let trends open a ticket. Write the reason beside each limit, so
that the next person can judge it.

### Told three ways

- **To a junior engineer:** use a fixed limit for sizes and a comparison for times.
- **To a senior engineer:** gate on low-variance metrics; use median-based trends for noisy ones,
  on constant hardware.
- **In an interview:** "I put hard budgets on bytes and request counts, because they are stable.
  Timings go into a trend against the median of earlier runs. In this [repository](glossary.md#repository) the trend needs
  three runs before it may call anything a regression."

### Questions

- **Interview:** Why a median and not an average?
  <details><summary>Answer</summary>One very slow run pulls an average up. The median hardly moves.</details>
- **Coding:** Write the rule "warn when the new value is 20% above the usual" as an expression.
  <details><summary>Answer</summary>`value > median(previous) * 1.2`</details>
- **Scenario:** The page budget fails after a harmless text change. What do you check?
  <details><summary>Answer</summary>What else shipped in the build: a new dependency or image. Compare the list of requests with the last good run.</details>

## Concept: arrival rate and honest load

### What it is

An arrival-rate test starts new requests at a fixed pace, however slow the answers are. The other
model keeps a fixed number of users who each wait for an answer before they ask again.

### Why we need it

Real customers do not wait for each other. When a service slows down, fixed users slow down with
it, send less, and the report looks better than the truth.

### Simple explanation

In k6, the executor chooses the model:

```js
export const options = {
  scenarios: {
    orders: {
      executor: 'constant-arrival-rate',
      rate: 20, // twenty new orders every second
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 50,
    },
  },
};
```

### Analogy

Rain on a roof. It falls at its own pace, whether or not the gutter keeps up. A queue of ten
people who each go back to the end is a different test: it can never overflow. The comparison
stops at limits: k6 needs enough virtual users to keep the pace.

### Diagram

```mermaid
flowchart LR
  subgraph Fixed users
    U[10 users] --> S1[Slow service] --> U
  end
  subgraph Arrival rate
    R[20 new requests a second] --> S2[Slow service] --> Q[A growing queue you can see]
  end
```

### Real-world example

Tickets for a concert go on sale at ten. People arrive because it is ten, not because the previous
person has finished. The queue is the whole problem.

### Enterprise and production example

Capacity teams take the arrival rate from last year's busiest hour, add a margin, and hold it for
the length of the peak. The result is a statement about customers, not about tools.

### In this repository

- [`order-flow.js`](../../packages/load-tests/scripts/order-flow.js) times each order from the request
  until it is confirmed.
- `pnpm perf:load --list` prints the profiles and their shapes.
- ADR [0008](../adr/0008-parallel-partitions-ordered-locks.md) tells how the first stress run led to
  parallel partitions.

### When to use it and when not to

- Use it to ask whether a service holds an expected load.
- Use it to find the point where a queue starts to grow.
- Do not use it against a system you do not own.
- Do not use fixed users to model customers; keep that for a known, closed group such as
  call-centre staff.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                  |
| --------------------------------------------- | ---------------------------------------------- |
| Shows queues as customers would feel them     | Needs enough virtual users, or it falls behind |
| The rate is easy to compare with real traffic | Can overload a shared system quickly           |

### Common mistakes

1. Reading the average time. The slowest customers disappear in it; read the 95th percentile.
2. Blaming the service when the load tool has run out of processor time.
3. Measuring the reply to the request, when the work happens later.

### Best practices

- Time the whole job, until the customer has the result.
- Watch the machine that sends the load as well as the one that receives it.
- Change one thing between two runs.

### Production recommendations

Give each script thresholds, so a run passes or fails by itself. Run heavy profiles on a schedule,
on your own services only.

### Told three ways

- **To a junior engineer:** new customers keep coming, even when the shop is slow.
- **To a senior engineer:** open workload models expose queueing; closed ones hide it, and the
  load generator must be ruled out first.
- **In an interview:** "I use an arrival rate, because customers do not wait for each other. A
  fixed number of users slows down with the service and hides the queue. Here the first stress run
  also taught us to check the load test itself, which was polling too hard."

### Questions

- **Interview:** Which percentile do you report, and why?
  <details><summary>Answer</summary>The 95th or 99th, since it describes the slow experience that an average hides.</details>
- **Coding:** Name the k6 setting that keeps 20 starts a second.
  <details><summary>Answer</summary>The `constant-arrival-rate` executor with `rate: 20` and `timeUnit: '1s'`.</details>
- **Scenario:** Response times are flat but fewer orders finish than you asked for. What do you check?
  <details><summary>Answer</summary>Whether k6 kept the pace: look at dropped iterations and at the processor of the sending machine.</details>

## Exercises

1. Say for each number whether it needs a budget or a trend: image bytes, load time, request
   count, memory.
2. Explain why the browser limits here are wide.
3. Name the question that each load profile answers.

## Hands-on lab

Run the browser performance specs, then the [smoke](glossary.md#smoke-test) profile against your own stack. A correct
result: k6 ends with its thresholds met, and the dashboard shows the orders.

```bash
npx pnpm test:perf
npx pnpm stack:up && npx pnpm perf:load            # smoke; then load, then stress
npx pnpm aiqa perf --all                           # every metric against its usual level
```

Grafana's "Load tests" dashboard (http://localhost:3000) shows k6 and the service side by side.

## Mini project

Write a page budget for one page: three limits with a reason for each. Add a spec that checks
them. Then add a large image to a local copy and see which limit reports it.

## Quiz

`pnpm aiqa quiz --topic performance` asks more questions on this subject. Three to start with:

1. Which numbers suit a hard budget? <details><summary>Answer</summary>Stable ones: bytes and request counts.</details>
2. What is the risk of fixed looping users? <details><summary>Answer</summary>They slow down with the service and hide the queue.</details>
3. How many earlier runs does the trend need here? <details><summary>Answer</summary>Three.</details>

## Flashcards

| Front           | Back                                  |
| --------------- | ------------------------------------- |
| Budget          | A fixed limit that fails the build    |
| Trend           | A comparison with the usual run       |
| Arrival rate    | New requests at a fixed pace          |
| 95th percentile | The time that 95 of 100 requests beat |

## Summary

Budget what is stable and follow the trend of what is noisy. Send load at a fixed pace, time the
whole job, and suspect the load test before the service.

## Revision

In a week, tell the story of the first stress run from memory: what looked slow, what was wrong,
what changed.

## See also

- [Playwright 7: quality checks](courses/playwright/07-quality-checks.md).
- [Data and messaging](06-data-and-messaging.md), for partitions and locks.
- Next: [Contracts](08-contracts.md).
