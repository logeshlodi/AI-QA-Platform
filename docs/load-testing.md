# Load testing

Every kind of load test, against the order service (Kafka, Postgres, MongoDB, RabbitMQ, gRPC), with k6.
One runner, one profile per type, every result in the run history and Allure:

```bash
pnpm stack:up                  # the order-service stack in Docker
pnpm perf:load --list          # the profiles
pnpm perf:load spike           # one of them; --flame adds a CPU flame graph of the service
pnpm perf:capacity             # a capacity note from the breakpoint and soak runs
pnpm perf:compare              # the same scenario in k6, JMeter, Gatling and Locust
pnpm k8s:test load browser     # the browser profile, in the Kubernetes cluster
```

Load the order service only, never a public site.

## The profiles

| Profile    | Shape                                                       | Gate                                                                                                                               | Runs where           |
| ---------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| smoke      | 2 orders/s, 30 s                                            | every endpoint within its SLO, 0 errors                                                                                            | every CI run         |
| pr         | 5 orders/s, 1 min, full traffic mix                         | every endpoint within its SLO; compared                                                                                            | every pull request   |
| load       | ramp to 20 orders/s, hold 2 min                             | p95 within SLO, errors under 1%                                                                                                    | Azure DevOps nightly |
| stress     | ramp past normal to 150 orders/s                            | no errors, no lost orders; latency recorded                                                                                        | Azure DevOps by hand |
| spike      | 2 to 20 orders/s in 10 s, 30 s, back down                   | no lost orders; within SLO 60 s after the spike                                                                                    | Azure DevOps nightly |
| soak       | 12 orders/s for 2 h                                         | memory growth over the second half (after a 40-min warm-up; shorter than 50 min: shown, not judged) under 10%, p95 drift under 20% | cluster, weekly      |
| breakpoint | +10 orders/s every 30 s until it fails                      | records `breakpoint_rate`, trended                                                                                                 | cluster, weekly      |
| volume     | a million orders seeded; reads, history pages, new orders   | reads and pages within SLO at that size                                                                                            | by hand or weekly    |
| deps       | 10 orders/s, 5 min; Kafka, then Postgres, stopped 30 s each | no lost orders; within SLO a minute after                                                                                          | Azure DevOps nightly |
| closed     | 20 looping customers with think time and pacing             | within SLO (compare its throughput with `load`)                                                                                    | by hand (learning)   |
| http2      | 5 orders/s through the TLS edge (Caddy)                     | over HTTP/2, within SLO                                                                                                            | Azure DevOps nightly |
| grpc       | 10 orders/s: PlaceOrder, then the WatchOrder stream         | PlaceOrder p95 < 300 ms, decided p95 < 2 s                                                                                         | Azure DevOps nightly |
| ws         | 10 orders/s followed on `/orders/{id}/updates`              | decided p95 < 2 s, connect p95 < 200 ms                                                                                            | Azure DevOps nightly |
| rabbitmq   | 5 notifications/s and 50 publishes/s over STOMP             | notified p95 < 2.5 s, receipt p95 < 100 ms                                                                                         | Azure DevOps nightly |
| kafka      | 100 orders/s written straight to `orders.placed`            | write p95 < 100 ms, no lost orders                                                                                                 | Azure DevOps nightly |
| browser    | 2 to 4 Chromium users on the web app (`BROWSER_USERS`)      | Web Vitals "good" at p75 (LCP, CLS, FCP, TTFB)                                                                                     | cluster, nightly     |

Each profile is its own test in the run history (`k6-order-flow-<profile>`), so each has its own
trend in the dashboard, in `aiqa perf` and in Grafana (the Load tests board's Profile filter).

## Workload model

**Open, not closed.** Every profile except `closed` starts work on a schedule (k6's arrival-rate
executors), as customers do: they do not wait for each other. A closed model, a fixed number of
users looping, slows its own arrivals when the system slows, so the load drops exactly when it
matters and the latency looks better than customers would see it. Run `closed` and `load` and compare
the requests per second: the closed run's falls when its p95 rises.

**A traffic mix.** Three kinds of work at fixed shares of the profile's rate: customers placing an
order and waiting for it (1.0), customers paging through their order history (0.5), and an admin
repricing a product (0.02), the one authenticated call.

**Think time and pacing** belong to the closed model: `closed` thinks 1 to 3 s before ordering, 2 to
5 s after, and paces each journey to at least 8 s, so a fast system does not just loop faster.

**Unique users from a file.** `data/customers.csv` holds 2,000 customers; each iteration takes the
next one (`SharedArray`, read once, shared by every virtual user).

**Auth at scale.** Each virtual user fetches its Keycloak token once and reuses it until 30 s before
it expires (`scripts/lib/auth.js`). `auth_token_fetches` in the run history shows it: a handful per
run, not one per request. A token per request would load Keycloak more than the service under test.

## SLOs, Apdex and the error budget

| Endpoint                   | Latency (p95) | Availability |
| -------------------------- | ------------- | ------------ |
| POST /orders               | 300 ms        | 99.5%        |
| GET /orders/{id}           | 200 ms        | 99.5%        |
| GET /customers/{id}/orders | 300 ms        | 99.5%        |
| PUT /products/{sku}        | 500 ms        | 99%          |
| order end to end           | 2 s           |              |

For each endpoint a run records p50, p90, p95 and p99, its **Apdex** (T = the latency objective:
within T satisfies, within 4T is tolerated, slower or failed frustrates; Apdex = (satisfied +
tolerated / 2) / all) and the **error budget spent**: failed requests over the failures the
availability objective allows for that many requests. 100% means the whole budget; more, the
objective was missed.

## Run-to-run comparison

After each run the runner compares its numbers with the same profile's earlier passing runs
(`src/compare.ts`). A metric is flagged as a regression only when it is both unusual, a robust z-score
over 3 against the median and the median absolute deviation, and materially worse, more than 10%
past the median. The median and MAD ignore one wild earlier run; the 10% rule stops a 2 ms wobble on
a 20 ms endpoint from firing. It needs five earlier runs and says so until then. The verdict is
printed, saved to `results/<profile>/comparison.txt` and shown on the CI run's summary; it flags, it
does not fail the build (the thresholds do that).

## Dependency failure

`deps` stops Kafka at 60 s and Postgres at 150 s, 30 s each, while orders keep coming. What it proves:

- **No order is lost.** Every order the service answered 202 must reach the database; the runner
  counts them after the run (`lost_orders`, must be 0). While Kafka is down the service answers 503
  with Retry-After instead of 202: refused, not lost.
- **The service rides it out.** A message whose handling hits an unreachable Postgres or MongoDB is
  retried with growing pauses (`apps/order-service/src/resilience.ts`); its Kafka offset is committed
  only once it is handled, so it cannot be skipped. If the consumer itself gives up, Docker restarts
  the service (`restart: unless-stopped`) and it resumes from the committed offset.
- **It recovers.** Orders started a minute after the last restart are back within their objective.

## Bottlenecks

Grafana's **Bottleneck** board (http://localhost:3000) puts the latency customers see next to what can
cause it: the service's CPU (one core is a Node.js service's ceiling), memory, event-loop delay,
garbage-collection time, Postgres connections (busy, idle and waiting: waiting means the pool is the
limit), Kafka consumer lag (from kafka-exporter) and the service's own processing time and retries.
Read down from the latency panel: what rose when latency did?

`pnpm perf:load <profile> --flame` adds a **flame graph**: 30 s of the service's CPU, sampled by V8's
profiler through `POST /debug/cpu-profile` (local stack only), saved as `service.cpuprofile` (opens
in Chrome DevTools) and drawn as `flame.svg` (wide boxes are where the time goes).

## Capacity planning

`pnpm perf:capacity` writes `results/capacity.md` from the latest breakpoint run and the latest soak
(or load) run, by **Little's law**: orders in flight L = arrival rate X x time each takes R; users =
X x (R + Z), Z being each user's think time between orders (`--think`, default 30 s). It plans at 70%
of the breakpoint (`--headroom`), leaving the rest for spikes. The numbers hold for the machine and the
settings they were measured on: re-run breakpoint and soak after a change of CPU, pool size or
partitions.

## Other protocols

- **gRPC**: k6's built-in client, PlaceOrder and the WatchOrder server stream (`scripts/grpc-flow.js`).
- **WebSocket**: k6's built-in client on the service's `GET /orders/{id}/updates` stream.
- **HTTP/2**: the `http2` profile goes through the TLS edge and checks every response came over h2.
- **Kafka producer load**: xk6-kafka, built into a k6 image with xk6 (`infrastructure/docker/k6/`,
  compose service `k6-kafka`, built the first time the profile runs). k6's automatic extension
  resolution does not offer xk6-kafka for k6 v2.
- **RabbitMQ**: over STOMP, through RabbitMQ's Web-STOMP plugin and k6's WebSocket client. xk6-amqp, the
  AMQP extension, has not changed since 2023 and does not build against k6 v2.

## In the cluster

`pnpm k8s:test load <profile>` runs any profile as a Kubernetes Job: the script, its modules and data
go in as one k6 archive. `--distributed 3` spreads it over three runner pods with the k6 operator
(installed the first time), each taking its share of the arrival rate; the runners stream to
Prometheus like one run. The browser profile runs in k6's browser image on the node's network. The
Kubernetes workflow runs browser nightly, and breakpoint, the distributed load and a two-hour soak
weekly.

## Every type in one run

Two pipelines run the whole set at once, by hand, instead of one profile chosen from a list:

- **GitHub Actions, "Performance (every type)"** (`.github/workflows/performance.yml`, Run workflow):
  browser performance and Lighthouse; every load profile on its own runner, in parallel (the browser
  profile in a kind cluster, since it needs the web app); breakpoint,
  soak and the capacity note together; and the same scenario in k6, JMeter, Gatling and Locust. Inputs:
  the soak length (20 minutes by default, 125 at most), the volume profile's order count and the flame
  graph. Every profile, breakpoint and soak included, runs on its own runner at the same time, and a
  last job writes the capacity note from the breakpoint and soak results: about 25 minutes with the
  default soak. One summary page lists every part and each profile's
  comparison with its earlier runs.
- **Jenkins, `Jenkinsfile.performance`** (a job of its own, Build with Parameters): the same parts one
  after another on the laptop, each profile a stage of its own that turns red without stopping the
  rest; the browser profile runs last, in the laptop's kind cluster (`pnpm k8s:up` starts or reuses it). It
  waits for the machine like the other laptop pipelines. Tick **Lightweight checkout** in the job: a
  full checkout into Jenkins' `@script` folder passes Windows' 260-character path limit. About 2.5 hours with the default 60-minute soak (3.5 with the full 125).

The per-push CI keeps its quick `smoke` (pushes) and `pr` (pull requests) load job, and
`Jenkinsfile.windows` its one-profile `LOAD_PROFILE` choice. A unit test fails if a profile added to
`profiles.ts` is missing from either pipeline.

## Reports

Each run leaves `results/<profile>/`: `summary.json`, `dashboard.html` (k6's own HTML report: rates,
latency and errors over time), `comparison.txt` and the k6 output (`run.log` when the laptop pipelines
run it). The latest run's summary and dashboard are also copied to `results/`, where the report hub and
Allure pick them up.

## Choosing a tool

`pnpm perf:compare` runs one scenario (5 orders a second for a minute, each polled until confirmed) in
k6, JMeter, Gatling and Locust (`packages/load-tests/compare/`), each in its own Docker image, and
prints one table of what each measured. The scenarios are written the way each tool's users write
them; the table and what it took to write each are in the learning guide.

|                | k6                                    | JMeter                             | Gatling                  | Locust                    |
| -------------- | ------------------------------------- | ---------------------------------- | ------------------------ | ------------------------- |
| Scripts in     | JavaScript                            | XML (GUI-edited)                   | Java, Kotlin, Scala      | Python                    |
| Open model     | arrival-rate executors                | timers on looping threads          | `injectOpen`             | no (looping users, paced) |
| Code review    | plain diff                            | XML diff, hard to read             | plain diff               | plain diff                |
| CI             | one binary or image                   | JVM, plugins                       | JVM, Maven or Gradle     | Python                    |
| Protocols here | HTTP, gRPC, WebSocket, browser, Kafka | HTTP, JMS, JDBC (plugins for more) | HTTP, JMS, gRPC (plugin) | HTTP (others by hand)     |

Measured on the laptop (7 Dec 2026), 5 orders a second for a minute against the same stack:

| Tool    | Orders | Failed | POST /orders p95 | End to end p95 | Wall time |
| ------- | ------ | ------ | ---------------- | -------------- | --------- |
| k6      | 300    | 0%     | 4 ms             | 35 ms          | 62 s      |
| JMeter  | 306    | 0%     | 9 ms             | 122 ms         | 66 s      |
| Gatling | 300    | 0%     | 7 ms             | not reported   | 78 s      |
| Locust  | 300    | 0%     | 25 ms            | 130 ms         | 67 s      |

The service was the same; the differences are the tools'. JMeter and Locust wait 100 ms or more
between polls where k6 starts at 25 ms, so their end-to-end times include more waiting; Locust's
Python client adds its own time to each request; Gatling's report has no session-level timing to
read, only per request; Gatling's wall time includes Maven compiling the simulation. JMeter's 306 is
its throughput timer catching up at the start.
