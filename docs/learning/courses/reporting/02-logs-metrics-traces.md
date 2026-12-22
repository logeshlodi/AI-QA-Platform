# Reporting 2: logs, metrics and traces

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Test reports, evidence and trends](01-test-reports.md)
- **Learning objectives:** by the end you can
  - write structured logs with levels and correlation ids, and keep secrets out of them;
  - explain the three signals of observability (logs, metrics, [traces](../../glossary.md#trace)) and the tools for each;
  - follow one failed test from its report to the service's logs and traces.

## Concept: structured logging, levels and correlation ids

### What it is

A **structured log** line is data, usually one [JSON](../../glossary.md#json) object per line, rather than free text: a time, a
message, and named fields. A **log level** (fatal, error, warn, info, debug, trace) says how important a
line is, so a setting can hide the detail. A **correlation id** is one value carried through every log
line, message and call that belongs to one request or one test, so they can all be found together.
Libraries such as **Winston** and **pino** do this in Node.

### Why we need it

When a test fails against a service, the service's logs say why, but only if you can find the right
lines among thousands. Structured fields and a correlation id turn that search into one query.

### Simple explanation

```ts
// The order service writes one JSON line per event, with the test's request id on every line.
const log = (message: string, extra: Record<string, unknown> = {}) =>
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      message: scrub(message), // personal data and secrets removed first
      requestId: currentRequestId(), // from the test's x-request-id header
      traceId: currentTraceId(),
      ...scrubFields(extra),
    }),
  );
// {"at":"2026-12-22T10:00:01Z","message":"order rejected","requestId":"aiqa-3f9c…","reason":"insufficient stock"}
```

```ts
// The same idea with Winston, which adds levels and outputs ("transports").
import winston from 'winston';
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.json(),
  transports: [new winston.transports.Console()],
});
logger.info('order rejected', { requestId, reason: 'insufficient stock' });
logger.debug('stock row', { sku }); // hidden at level info
```

### Analogy

A parcel's tracking number. Every depot scans it, so the whole journey can be listed by one number,
instead of asking each depot what it saw that day.

### Diagram

```mermaid
sequenceDiagram
  participant T as Test
  participant OS as Order service
  participant K as Kafka
  participant C as Consumer
  T->>OS: POST /orders, x-request-id aiqa-3f9c
  OS->>OS: log {"requestId":"aiqa-3f9c","message":"order placed"}
  OS->>K: message with the request id in its headers
  K->>C: deliver
  C->>C: log {"requestId":"aiqa-3f9c","message":"order confirmed"}
  Note over T,C: one query for aiqa-3f9c finds the whole story
```

### Real-world example

A test failed with "500". The service logged "error" with no context, thousands of times a day. Adding
the request id to every line, and sending it from the test, found the one stack trace in seconds.

### Enterprise and production example

Companies log structured JSON with levels. They propagate a request id or trace id through every hop
([HTTP](../../glossary.md#http) headers, message headers), redact personal data before writing, and send logs to one central store.

### In this repository

- `apps/order-service/src/main.ts`: the `log` function writes JSON lines with `requestId` and `traceId`;
  `log-redaction.ts` replaces e-mails, card numbers (Luhn-checked), bearer tokens, [JWTs](../../glossary.md#jwt), [URL](../../glossary.md#url) credentials
  and [API](../../glossary.md#api) keys before a line is written.
- `packages/shared/src/correlation.ts`: each test attempt gets a request id and a trace id, sent as
  `x-request-id` and a [W3C](../../glossary.md#w3c) `traceparent`; tests log each call as one JSON line, never the body.
- The order service passes the request id on in Kafka and RabbitMQ messages, so consumers log it too.
- Log levels: the service's lines have no level field, and `@aiqa/shared` has a pino logger
  (`getLogger`, set by `LOG_LEVEL`) that nothing calls yet. Winston is taught here for the many teams
  that use it.

### When to use it and when not to

- Structured lines with a correlation id for every service and test helper.
- Levels so debug detail can be turned on without a code change.
- Not request or response bodies in logs; not personal data.

### Advantages and disadvantages

| Advantages                              | Disadvantages                                           |
| --------------------------------------- | ------------------------------------------------------- |
| One query finds a request's whole story | Ids must be passed through every hop by hand or library |
| Machine-readable: filter, count, alert  | Logs cost storage; noisy debug logs cost more           |

### Common mistakes

1. Free-text logs that cannot be filtered.
2. A correlation id that is lost at the message broker.
3. Logging the request body "for debugging", with a token inside.

### Best practices

- Redact before writing, centrally.
- One id generated by the test, carried everywhere.

### Production recommendations

Standardise the log fields across services, set the level per environment, redact by default, and
alert on error rates rather than on single lines.

### Told three ways

- **To a junior engineer:** log data, not sentences, and tag every line with the request's id.
- **To a senior engineer:** JSON lines, levels, request and trace ids propagated through HTTP and message
  headers, redaction before writing.
- **In an interview:** "Each test attempt sends an x-request-id and a W3C traceparent. The order service
  puts the request id on every JSON log line and passes it on through Kafka and RabbitMQ, so one query
  finds a test's whole story. Logs are redacted before they're written."

### Questions

- **Interview:** Why a correlation id?
  <details><summary>Answer</summary>To find every log line, message and call of one request or test with one query.</details>
- **Coding:** Log at info with Winston and hide debug lines.
  <details><summary>Answer</summary>`winston.createLogger({ level: 'info', format: winston.format.json(), transports: [...] })`</details>
- **Scenario:** The consumer's lines lack the request id. Where is it lost?
  <details><summary>Answer</summary>At the broker: it must travel in the message headers.</details>

## Concept: metrics, dashboards and central logging

### What it is

**Metrics** are numbers over time: requests per second, error rate, latency percentiles, test pass rate.
**Prometheus** collects them by scraping each service's `/metrics` endpoint, or receives them pushed (a
**Pushgateway** for short jobs such as test runs). **Grafana** draws dashboards and alerts from them.
**Central logging** collects every service's logs in one store: **Loki** (with an agent such as Alloy),
or the **Elastic** stack (Elasticsearch, Logstash or Beats, Kibana).

### Why we need it

A test can pass while the service behind it is degrading: errors rising, latency drifting. Metrics show
that. Central logs mean nobody has to log in to each machine to read files.

### Simple explanation

```ts
// The order service's own metrics (apps/order-service/src/metrics.ts, OpenTelemetry, Prometheus format).
export const ordersProcessed = meter.createCounter('orders_processed', {
  description: 'Orders handled, by outcome: confirmed, rejected, duplicate, invalid',
});
export const processingSeconds = meter.createHistogram('order_processing_seconds', {
  description: 'Time from receiving an order message to publishing the result',
});
```

```text
Loki (LogQL):       {service="order-service"} |= "aiqa-3f9c"
Elastic (KQL):      service:"order-service" and requestId:"aiqa-3f9c"
Prometheus (PromQL): rate(http_server_responses{status=~"5.."}[5m])
```

### Analogy

Metrics are a car's dashboard gauges: speed, fuel, temperature, at a glance. Central logging is the
service history of every car in the fleet, in one filing cabinet.

### Diagram

```mermaid
flowchart LR
  OS[order service] -- /metrics scrape --> PR[Prometheus]
  RUNS[test runs] -- push --> PGW[Pushgateway] --> PR
  K6[k6] -- OTLP --> PR
  OS -- container logs --> AL[Alloy] --> LK[Loki]
  PR --> GF[Grafana dashboards and alerts]
  LK --> GF
  ES["Elastic: Beats, Elasticsearch, Kibana (the other common stack)"]
```

### Real-world example

A team's nightly tests all passed while the service's p95 latency had tripled over a week. A Grafana
panel of latency per endpoint, with an alert, showed the change on its first night.

### Enterprise and production example

Companies run Prometheus and Grafana (or a hosted equivalent) for metrics, and Loki or Elastic for logs.
They keep dashboards per service and per test suite, and alerts on objectives (SLOs) rather than on raw values.

### In this repository

- `infrastructure/docker/stack.compose.yml`: Prometheus scrapes the order service and receives k6 metrics over
  OpenTelemetry. A Pushgateway takes test metrics, Loki with Alloy reading the stack's container logs, Grafana with
  dashboards for test runs, the order service, load tests and bottlenecks.
- The history reporter pushes each run's metrics when `AIQA_PUSHGATEWAY` is set, so the "Test runs"
  board shows pass rate and duration.
- `files/prometheus/synthetic.rules.yml` alerts on a failing or silent synthetic probe.
- The stack uses Loki, not Elastic; the Elastic queries above are taught for teams that use it.

### When to use it and when not to

- Metrics for anything you want to see trend or alert on.
- A Pushgateway for short-lived jobs; scraping for long-running services.
- Not metrics with an unbounded label (a user id): it explodes storage.

### Advantages and disadvantages

| Advantages                                   | Disadvantages                                     |
| -------------------------------------------- | ------------------------------------------------- |
| Trends and alerts at a glance                | More systems to run and keep up                   |
| Central logs searchable across every service | High-cardinality labels and noisy logs cost a lot |

### Common mistakes

1. Alerting on every spike instead of on objectives.
2. A label per user or per order.
3. Dashboards nobody looks at.

### Best practices

- Name metrics with units (`_seconds`, `_total`).
- A dashboard per question: "is the service healthy?", "did the run pass?"

### Production recommendations

Alert on SLOs and error budgets, keep dashboards in code, and review alert noise regularly.

### Told three ways

- **To a junior engineer:** metrics are numbers over time; Grafana draws them; logs go to one place.
- **To a senior engineer:** Prometheus scrape and push, [OTLP](../../glossary.md#otlp) from k6, Loki with Alloy, Grafana boards as
  code, alerts on objectives; Elastic as the alternative.
- **In an interview:** "The stack runs Prometheus scraping the order service and receiving k6 over OTLP,
  a Pushgateway for test-run metrics, and Loki fed by Alloy from the containers' logs. Grafana boards cover
  test runs, the service, load tests and bottlenecks, with alerts on synthetic probes."

### Questions

- **Interview:** Why a Pushgateway for test runs?
  <details><summary>Answer</summary>A run ends before Prometheus could scrape it, so it pushes its metrics.</details>
- **Coding:** Find every log line of request `aiqa-3f9c` in Loki.
  <details><summary>Answer</summary>`{service="order-service"} |= "aiqa-3f9c"`</details>
- **Scenario:** Tests pass but customers complain the site is slow. What would show it?
  <details><summary>Answer</summary>A latency metric per endpoint on a dashboard, with an alert on its objective.</details>

## Concept: distributed tracing and OpenTelemetry

### What it is

A **trace** follows one request across every service it touches, as a tree of **spans** (one per step: an
HTTP call, a Kafka hop, a database query) with their timings. **OpenTelemetry** (OTel) is the standard way
to produce traces, metrics and logs, with one [SDK](../../glossary.md#sdk) and the OTLP protocol. Backends such as **Jaeger** and
**Tempo** store and show traces.

### Why we need it

When an order takes eight seconds, logs say it was slow; a trace says which hop was slow. For tests, a
trace shows exactly what one test's calls did inside the system.

### Simple explanation

```text
trace 4bf92f3577b34da6a3ce929d0e0e4736   (the test's trace id, from its traceparent header)
└─ POST /orders                       120 ms   order-service
   ├─ INSERT orders                    8 ms    postgres
   ├─ publish orders.placed            3 ms    kafka
   └─ consume orders.placed           95 ms    order-service
      └─ UPDATE stock                 80 ms    postgres   ← the slow part
```

```bash
# Turn tracing on: point the service at an OTLP endpoint.
OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318   # Docker stack: Jaeger, UI at http://localhost:16686
OTEL_EXPORTER_OTLP_ENDPOINT=http://tempo:4318    # Kubernetes chart: Tempo, through Grafana
```

### Analogy

A relay race with a split time for each leg: the total time says the team was slow; the splits say which
leg.

### Diagram

```mermaid
flowchart LR
  T["test: traceparent 00-trace-span-01"] --> OS[order service span]
  OS --> PG[Postgres span]
  OS --> KF["Kafka hop (context in headers)"]
  KF --> CN[consumer span]
  CN --> PG2[Postgres span]
  OS -- OTLP --> J["Jaeger (Compose) or Tempo (Kubernetes)"]
  J --> UI["trace view: which hop was slow"]
```

### Real-world example

A checkout was slow only under load. Logs showed nothing unusual. A trace showed the stock update waiting
on a row lock held by another order, which pointed straight at the fix.

### Enterprise and production example

Companies instrument every service with OpenTelemetry and propagate W3C trace context through HTTP and
message headers. They sample traces in [production](../../glossary.md#production), and link traces, logs and metrics by trace id in one tool.

### In this repository

- `apps/order-service/src/tracing.ts`: OpenTelemetry tracing, on when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
  One order is one trace: the HTTP request, the Kafka hop (context in the message headers) and the Postgres
  and MongoDB calls.
- The Compose stack sends traces to Jaeger; the Kubernetes chart sends them to Tempo, shown in Grafana.
- `packages/data-framework/tests/observability/tracing.spec.ts` asserts on traces through Jaeger's API;
  `prometheus.spec.ts` asserts on metrics.
- Tests send a W3C `traceparent` with the test's trace id, so the trace of one test can be opened directly.

### When to use it and when not to

- Tracing in any system with more than one service or an asynchronous hop.
- Trace [assertions](../../glossary.md#assertion) in tests where the path through the system is the behaviour.
- Not 100 % sampling in a high-traffic production system.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                                            |
| ---------------------------------------------- | -------------------------------------------------------- |
| Shows exactly where time goes across services  | Every service must be instrumented and propagate context |
| One standard (OpenTelemetry) for every backend | Traces are large; production needs sampling              |

### Common mistakes

1. Trace context lost at the message broker.
2. Tracing only the first service.
3. No link between a test and its trace.

### Best practices

- Propagate W3C `traceparent` everywhere, including message headers.
- Put the trace id in log lines, so logs and traces link.

### Production recommendations

Instrument with OpenTelemetry once, export to whichever backend the company uses, sample by policy, and
link traces from alerts and test reports.

### Told three ways

- **To a junior engineer:** a trace shows every step of one request and how long each took.
- **To a senior engineer:** OpenTelemetry SDK, OTLP export, W3C context through HTTP and Kafka headers,
  Jaeger or Tempo, trace assertions in tests.
- **In an interview:** "The order service is instrumented with OpenTelemetry. One order is one trace
  across HTTP, the Kafka hop and the database calls, exported over OTLP to Jaeger in Compose or Tempo in
  Kubernetes. Tests send a traceparent, so a failed test links to its trace, and the data suites assert on
  traces through Jaeger's API."

### Questions

- **Interview:** Span or trace?
  <details><summary>Answer</summary>A span is one step; a trace is the tree of spans for one request.</details>
- **Coding:** Turn on tracing for the order service in the Docker stack.
  <details><summary>Answer</summary>Set `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318` (the stack does).</details>
- **Scenario:** The trace stops at Kafka. Why?
  <details><summary>Answer</summary>The trace context is not passed in the message headers.</details>

## Exercises

1. Write a structured log line for "payment refused" with the fields a support person would need.
2. Write a PromQL query for the share of 5xx responses over five minutes.

## Hands-on lab

Run `pnpm stack:up`, then the data suites. Open Jaeger at `http://localhost:16686` and find one order's
trace; open Grafana at `http://localhost:3000`, go to Explore, and find the same request in Loki by its
request id.

## Mini project

Add a correlation id to a small Node service of your own. Read `x-request-id`, put it on every log line
with pino or Winston, and pass it on to the next call.

## Quiz

1. What three signals make up observability? <details><summary>Answer</summary>Logs, metrics and traces.</details>
2. Where do this stack's container logs go? <details><summary>Answer</summary>Alloy reads them and sends them to Loki.</details>
3. Which backend shows traces in the Docker stack? <details><summary>Answer</summary>Jaeger.</details>

## Flashcards

| Front          | Back                                                    |
| -------------- | ------------------------------------------------------- |
| Structured log | One JSON object per line, with named fields             |
| Correlation id | One id on every line and call of one request            |
| Prometheus     | Collects metrics by scraping or push                    |
| Loki / Elastic | Central log stores                                      |
| OpenTelemetry  | The standard for traces, metrics and logs; exports OTLP |

## Summary

Structured logs with a correlation id make one request findable everywhere, after redaction. Metrics and
dashboards show trends and drive alerts; central logging puts every service's lines in one place.
Traces, through OpenTelemetry, show which hop of a request was slow, and link a failed test to what it did.

## Revision

In a week, explain from memory how you would go from a failed API test to the slow database query.

## See also

- [The course index](README.md).
- `docs/reports.md`, "Correlation ids", and `docs/load-testing.md`, "Bottlenecks".
