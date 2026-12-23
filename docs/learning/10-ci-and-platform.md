# CI, observability and Kubernetes

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [CI/CD 1: how a pipeline runs](courses/ci-cd/01-how-a-pipeline-runs.md) and
  [Kubernetes 1](courses/kubernetes/01-clusters-pods-services.md)
- **Learning objectives:** by the end you can
  - say what each [CI](glossary.md#ci) job proves when it fails;
  - explain why test results belong beside the service's own metrics;
  - follow a failing test to the exact call that caused it.

This guide shows how the suite runs in three CI systems, how [flaky tests](glossary.md#flaky-test) are found, and how
results reach Grafana. It ends with the same suites running on Kubernetes.

## CI

The same stages run on [GitHub](glossary.md#github) Actions (`.github/workflows/ci.yml`), Azure DevOps (`azure-pipelines.yml`)
and Jenkins (`infrastructure/jenkins/Jenkinsfile.windows`). On GitHub:

- One shared setup action (`.github/actions/setup`): Node, pnpm, a cached install, and [Playwright](glossary.md#playwright)
  browsers matched to the installed Playwright version, so an update needs no workflow change.
- The [UI](glossary.md#ui) specs run in three shards; a final job merges their reports into one, and into the run history.
- Security, contracts, the data suites, browser performance, k6, Lighthouse and the visual check each have their own job. A failure therefore says what kind of problem it is.

## Observability

| Signal                                                                                           | Where it goes                                                           |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Service metrics (orders, processing time)                                                        | Prometheus, Grafana "Order service"                                     |
| k6 load metrics                                                                                  | OpenTelemetry into Prometheus, "Load tests"                             |
| Test results (pass rate, duration, flaky, performance numbers)                                   | Pushgateway, then Prometheus, "Test runs" ([ADR](glossary.md#adr) 0010) |
| Logs of every pod                                                                                | Loki, through Alloy                                                     |
| [Traces](glossary.md#trace): one order from `POST /orders` through Kafka to Postgres and MongoDB | Tempo, linked to the logs                                               |

## Kubernetes

`pnpm k8s:up` creates a local kind cluster and installs the whole stack from one Helm chart
(`infrastructure/kubernetes/aiqa-stack`). The suites run as Kubernetes Jobs; UI Jobs connect to one
shared Playwright browser server instead of launching browsers. ADR 0009 explains the choices, including
why `exposeNetwork: '<loopback>'` was needed.

## Ideas worth being able to explain

- **Why shard, and what it costs:** wall-clock time against setup cost per shard and a merge step.
- **Retries hide flakiness unless you record them.** CI retries twice; the history marks those passes.
- **A test is a client of the system's telemetry.** When a test fails, the trace id in the service log
  takes you from the failing request to the exact database call.

## Concept: test results as telemetry

### What it is

Telemetry is what a system reports about itself: numbers, logs and traces. Treating test results
as telemetry means sending pass rates, durations and flaky counts to the same place as the
service's own numbers.

### Why we need it

A report answers "what failed in this run?". It cannot answer "did the tests get slower when the
service did?". Side by side on one time line, the two explain each other.

### Simple explanation

After each run, a reporter sends a few numbers to a store that keeps them over time. A dashboard
draws them next to the service. Each test request also carries a trace id, so a red test leads to
the log lines it caused.

### Analogy

A doctor's chart. The temperature alone is a number. Next to the medicine and the time, it is an
explanation. The comparison stops at cause: two lines moving together are a hint, not a proof.

### Diagram

```mermaid
flowchart LR
  T[Test run] -->|pass rate, duration, flaky| P[Pushgateway]
  P --> M[(Prometheus)]
  S[Service] -->|orders, processing time| M
  M --> G[Grafana: one time line]
  T -->|trace id| L[Logs and traces]
  L --> G
```

### Real-world example

A delivery firm sees late parcels every Friday. Only when it draws the roadworks on the same chart
does the reason appear.

### Enterprise and production example

Platform teams show one page per service: its health, its last deployments and its test results.
During an outage, everyone starts from the same picture.

### In this repository

- [`push.ts`](../../packages/reporting-engine/src/push.ts) sends the numbers after a run.
- ADR [0010](../adr/0010-test-metrics-through-pushgateway.md) explains why they go through a
  gateway: a test run ends before anyone could ask it.
- `pnpm aiqa flaky` lists the tests that changed colour in recent runs.

### When to use it and when not to

- Use it when many runs a day make single reports hard to follow.
- Use it when the same people care for the tests and the service.
- Do not use it instead of the report; a chart does not show which [assertion](glossary.md#assertion) failed.

### Advantages and disadvantages

| Advantages                                  | Disadvantages                       |
| ------------------------------------------- | ----------------------------------- |
| Shows slow change across weeks              | One more system to run              |
| Links a failure to its cause in the service | Too many labels make the store slow |

### Common mistakes

1. Sending every test as its own series. Send totals and a few named tests.
2. A dashboard that nobody has a question for.
3. Reading two lines that move together as cause and effect.

### Best practices

- Start from a question, such as "are tests slower since the upgrade?".
- Send the [commit](glossary.md#commit) with the numbers.
- Put the trace id in the failure message.

### Production recommendations

Alert on the trend of the pass rate and of flaky tests, not on single failures. Decide how long
the numbers are kept.

### Told three ways

- **To a junior engineer:** send the test numbers to the same screen as the service numbers.
- **To a senior engineer:** push low-cardinality run metrics, correlate by commit and trace id,
  and keep reports for detail.
- **In an interview:** "We push pass rate, duration and flaky counts to Prometheus, next to the
  service's metrics. A gateway is needed because a run ends before it could be asked. When a test
  fails, its trace id takes me to the exact database call."

### Questions

- **Interview:** Why does a test run push its numbers when a service waits to be asked?
  <details><summary>Answer</summary>The run is over within minutes. The store might ask when nobody is there to answer.</details>
- **Coding:** Name three labels that are safe on a test metric, and one that is not.
  <details><summary>Answer</summary>Suite, branch and result are safe. The full test title is not, since each new value makes a new series.</details>
- **Scenario:** The dashboard shows tests slower since Tuesday. What is your next step?
  <details><summary>Answer</summary>Look at what changed on Tuesday: deployments, tests added, the machine. Then open a trace of one slow test.</details>

## Exercises

1. Pick three CI jobs and say what kind of problem each one reports.
2. Explain the difference between a flaky test and a regression, using the run history.
3. Say what sharding costs.

## Hands-on lab

Look at the run history. If you have Docker and kind, start the cluster and run the data suites in
it. A correct result: the job ends green, and the status command lists the running pods.

```bash
npx pnpm aiqa history --suite ui
npx pnpm k8s:up && npx pnpm k8s:test data && npx pnpm k8s:status
```

Grafana in the cluster is http://localhost:30300.

## Mini project

Write down one question about your suite that a single report cannot answer. Find the numbers that
would answer it, and sketch the chart. Then check whether Grafana already shows it.

## Quiz

`pnpm aiqa quiz --topic platform` asks more questions on this subject. Three to start with:

1. When is a test flaky in this [repository](glossary.md#repository)? <details><summary>Answer</summary>It passed only on a retry, or changed colour at least twice in recent runs.</details>
2. Why record retries? <details><summary>Answer</summary>A retry that passes hides the problem unless it is counted.</details>
3. What links a failed test to a log line? <details><summary>Answer</summary>The trace id.</details>

## Flashcards

| Front       | Back                                      |
| ----------- | ----------------------------------------- |
| Telemetry   | What a system reports about itself        |
| Pushgateway | Keeps numbers from jobs that end quickly  |
| Trace id    | Follows one request through every service |
| Shard       | One part of a suite on its own machine    |

## Summary

Let each job say what kind of problem it found. Record every run, and count passes on a retry. Put
the test numbers beside the service's own.

## Revision

In a week, explain from memory how you would get from a red test to the database call behind it.

## See also

- [Reporting 2: logs, metrics and traces](courses/reporting/02-logs-metrics-traces.md).
- [Kubernetes 2: Jobs, config and storage](courses/kubernetes/02-jobs-config-storage-playwright.md).
- Next: [Test agents](11-test-agents.md).
