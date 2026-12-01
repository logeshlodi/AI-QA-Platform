# Reports: Allure, the report hub, KPIs and correlation ids

Every suite writes its own report (Playwright HTML, JUnit, k6's summary). This page is about the
views that bring them together: one Allure report for the whole run, a hub that links every report,
the KPI page in the web app, and the ids that tie a failed test to the service's logs.

```mermaid
flowchart LR
  subgraph Suites
    UI[UI] & API[API] & DATA[Data] & MOB[Mobile] & WEB[Web app] & CON[Contract]
    K6[k6]
    AG[Agent evals]
  end
  UI & API & DATA & MOB & WEB & CON --> AR[allure-results per suite]
  K6 --> SUM[summary.json]
  AG --> HIST[(Run history)]
  DATA -- x-request-id, traceparent --> SVC[Order service] --> LOGS[JSON log lines]
  AR & SUM & HIST & LOGS --> MERGE[pnpm report:allure] --> ALLURE[Allure report + history.jsonl]
  ALLURE & HIST --> HUB[pnpm report:hub: index, lineage, one nav bar]
  HIST --> KPI[Web app: KPIs page]
```

## Try it on your machine

```sh
pnpm report:clean                 # forget the last run's results (history is kept)
pnpm test:api                     # any suites you like: test:ui, test:data, test:mobile, test:contract ...
pnpm report:allure                # reports/allure/report, history in reports/allure/history.jsonl
pnpm report:hub                   # reports/hub/index.html
pnpm report:serve                 # opens the hub on http://localhost:9323
```

Open the Allure report through `pnpm report:serve` (or `npx allure open reports/allure/report`): it
loads its data with `fetch`, which browsers do not allow from a `file://` page.

## The Allure report

`pnpm report:allure` (`scripts/reports/allure.ts`, logic in `packages/reporting-engine/src/allure.ts`):

- **Every suite.** It merges the `allure-results` of the UI, API, data, mobile, web app and contract
  suites (whichever ran), labelling each result with its suite, so the tree reads Suite › spec file ›
  describe block, and the browser or device is kept as the `project` label.
- **k6 and the agents.** k6 does not write Allure results, so each k6 threshold becomes a result
  (failed when it was crossed). The latest agent-eval runs come from the run history.
- **Categories.** Failures are filed as _environment_, _test defect_, _product defect_, _flaky_ or
  _not classified yet_, with the same rules the triage step uses (`allurerc.mjs`; a unit test fails if
  the two drift apart).
- **Environment.** CI system, branch, commit, build number, Node and OS are on the overview page.
- **Traces and videos.** Playwright's traces, videos and screenshots are attached to each test.
- **History.** Allure keeps its history in one JSON-lines file. Each CI system keeps that file between
  runs (see below), so the report shows how each test went over the last 30 runs.

## Correlation ids: from a failed test to the service's logs

Each API and data test sends two headers on every call:

- `x-request-id: aiqa-<16 hex>`: one per test attempt. The order service writes it on every log line
  for that request, sends it back in the response, and passes it on in the Kafka and RabbitMQ
  messages it publishes, so the consumer's lines carry it too.
- `traceparent: 00-<trace id>-<span id>-01` (W3C): one trace id per test, a new span per call. With
  tracing on (Kubernetes), Tempo shows the test's calls as one trace.

The tests also log each call as one JSON line (`method, path, status, ms, requestId, traceId`;
never the body or the query string) and attach them to the test as `api-calls.jsonl`.

In the Allure report a correlated test then has:

- **its service log lines**, attached as "order-service log lines for aiqa-…": CI saves
  `docker compose logs order-service` (`pnpm stack:logs`) and the merge picks the lines with the
  test's request id. This works anywhere Docker runs, with no Loki;
- **links to Loki and Tempo** in Grafana (Kubernetes stack, `AIQA_GRAFANA_URL`, default
  `http://localhost:30300`).

To see it with a real failure, run the demo failure (skipped unless asked for):

```sh
pnpm stack:up
AIQA_DEMO_FAILURE=1 pnpm test:data --grep @demo-failure     # Windows cmd: set AIQA_DEMO_FAILURE=1 && ...
pnpm stack:logs && pnpm report:allure && pnpm report:hub && pnpm report:serve
```

The failed test is under Categories › Product defect, and its attachment shows the service logging
`order rejected` with the reason (insufficient stock), all with the test's request id.

## The report hub

`pnpm report:hub` writes `reports/hub/index.html` for the run:

- a table of every report type (Allure, Playwright HTML per suite, the run-history dashboard, k6,
  Lighthouse, accessibility, coverage, mutation, agent evals, test data, environment), each
  **present**, **missing** (the run did not produce it) or **off** (switched off with
  `AIQA_REPORTS_OFF=coverage,mutation`); when the same report is found twice, the newest is used and
  the other is listed as a duplicate;
- every report copied under `reports/hub/r/<id>/` with **the same navigation bar** added to its pages;
- **specs and the reports that cover them**, with their pass, fail and skip counts;
- a **lineage graph**: specs → runs → reports → artifacts (traces, videos, screenshots, logs).

## The KPI page

The web app's **KPIs** page (`/kpis`) shows, over the 30 days up to the newest run:

- **pass rate by pipeline**: runs, the share of green runs, and the share of green tests, for GitHub
  Actions, Jenkins and Azure DevOps (each run now records which CI system ran it);
- **run time by suite**: the median, the last run, and how far the last run is from the median;
- **failure categories by day**: each failed test counted once per run, after retries;
- **flaky tests**: the count, and flaky outcomes per day.

## In CI

|                 | GitHub Actions                                                | Jenkins (Windows)                       | Azure DevOps (Windows)                                        |
| --------------- | ------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------- |
| Allure report   | the `allure` job, artifact `allure-report`                    | build artifacts `reports/allure/report` | run artifact `allure-report`                                  |
| History kept in | the Actions cache                                             | the job's workspace                     | `AIQA_ALLURE_HISTORY` on the agent (the workspace is cleaned) |
| Report hub      | artifact `report-hub`                                         | build artifacts `reports/hub`           | run artifact `report-hub`                                     |
| Sample report   | GitHub Pages, from `main`: `/allure-report/` on the docs site | the Allure plugin's link, if installed  | —                                                             |

To read a downloaded report, unzip it and run `pnpm report:serve <folder>`.

**Jenkins Allure plugin (optional).** Manage Jenkins › Plugins › Available › "Allure", install, then
Manage Jenkins › Tools › Allure Commandline › Add, "Install automatically". The pipeline already
calls it when it is there, and skips it with a message when it is not.

**Azure DevOps report tab (optional).** A report tab needs a Marketplace extension (search the
Marketplace for "Allure"), installed by an organisation admin. Until then the report is the
`allure-report` artifact of each run.
