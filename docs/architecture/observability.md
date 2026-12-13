# Architecture: reporting and observability

How a run becomes reports, trends and dashboards, and how the system under test is watched while it
is tested.

## Reporting flow

```mermaid
flowchart LR
  subgraph Runners
    PW[Playwright: UI, API, data, mobile]
    K6[k6 load tests]
    AG[Agent evals]
  end
  PW --> HTML[Playwright HTML report, traces, videos]
  PW --> JUNIT[JUnit XML: the CI system's test tab]
  PW --> ALL[Allure results]
  PW & K6 & AG --> STORE[(Run history: .aiqa/history, SQLite or JSON)]
  STORE --> DASH[HTML dashboard: trends, flaky tests, failures]
  STORE --> PDF[PDF report]
  STORE --> CLI[aiqa history, flaky, perf]
  STORE --> WEB[Web app pages]
  STORE --> MCP[MCP server tools, for the agents]
  PW & K6 -- when a gateway is set --> PG[Pushgateway] --> PROM[Prometheus] --> GRAF[Grafana: Test runs]
```

The run history is the source of truth and needs nothing else installed. Grafana is the shared,
live view when the stack is up.

All the Allure results, the k6 thresholds and the agent evals are merged into one Allure report for
the run, and a report hub links every report with one navigation bar; the web app's KPI page reads the
run history. Tests send `x-request-id` and `traceparent`, so a failed test in Allure carries the
service's own log lines for it, and links to Loki and Tempo. How to use them: [Reports](../reports.md).

## Watching the system under test

```mermaid
flowchart LR
  SVC[Order service] -- metrics --> PROM[Prometheus]
  SVC -- traces, OpenTelemetry --> TEMPO[Tempo]
  SVC -- logs --> ALLOY[Alloy] --> LOKI[Loki]
  PROM & TEMPO & LOKI --> GRAF[Grafana: a log line links to its trace and back]
```

## One order, end to end

What the data suites check, and what a trace in Tempo shows for one order:

```mermaid
sequenceDiagram
  autonumber
  participant T as Test
  participant API as Order service HTTP
  participant K as Kafka
  participant W as Order worker
  participant PG as Postgres
  participant MG as MongoDB
  participant RMQ as RabbitMQ
  T->>API: POST /orders
  API->>K: orders.placed (keyed by order id)
  K->>W: consume, in order per partition
  W->>PG: one transaction: order, lines, stock (locked in SKU order)
  W->>MG: audit entry
  alt valid and in stock
    W->>K: orders.confirmed
    W->>RMQ: order.confirmed notification
  else rejected
    W->>K: orders.rejected
    W->>RMQ: order.rejected notification
  else unreadable
    W->>K: orders.dlq
  end
  T->>API: GET /orders/:id until it settles
```

Partitions run in parallel and each in order, so every event for one order is handled in the
sequence it was sent.

## Agent traces

Agents trace their work with OpenTelemetry, using the Gen AI conventions
(`packages/ai-agents/src/tracing.ts`). `inAgentSpan()` wraps an agent call, a tool call or a workflow
step in a span named for its operation (`invoke_agent triage`, `execute_tool run-specs`), with
`gen_ai.agent.name`, `gen_ai.request.model`, `gen_ai.provider.name`, `gen_ai.conversation.id` (the
run id) and the tokens used (`gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`). Spans
started inside another become its children, so a workflow run is one trace with a span per step.

`startAgentTracing()` writes every span to `.aiqa/agents/spans.jsonl` as it ends, so a trace can be
read on any machine, and a crashed run keeps its spans up to the crash. When
`OTEL_EXPORTER_OTLP_ENDPOINT` is set, the same spans also go to that endpoint: Jaeger in the Docker
stack (`http://localhost:4318`), Tempo in the cluster. Without tracing started, the spans are no-ops.

The workflow engine (`packages/ai-agents/src/workflow/engine.ts`) traces every run this way without
being asked. The run is the root span, `invoke_agent workflow`, and each step is a child named for its
kind (`invoke_agent triage`), with `aiqa.step.id` and `aiqa.step.risky`. A step that throws is an
error span with the message. The run's span stays OK and says how the run ended in
`aiqa.workflow.status` (`done`, `failed`, `denied`), because a failed run is an outcome, not a crash.
A run resumed from its checkpoint is a new trace with the same `gen_ai.conversation.id` and
`aiqa.workflow.resumed: true`, so the two halves of one run can be found together.
