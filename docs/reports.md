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
  (failed when it was crossed). The latest agent-eval runs come from the run history, when they ran in the last 24 hours
  (`AIQA_ALLURE_HISTORY_MAX_AGE_HOURS`), so an old eval is never shown as this run's.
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

## Quarantined tests

A test the flaky hunter has confirmed as flaky can be quarantined instead of retried forever or
deleted. Quarantine keeps it running, out of the way:

- `quarantine.json` at the repository root lists the tests (title, suite, reason, who, since). Edit
  it with the CLI, not by hand:

  ```bash
  pnpm aiqa agents flaky --quarantine        # add the hunter's confirmed findings
  pnpm aiqa quarantine add --title "checkout completes" --reason "Finish click times out under load"
  pnpm aiqa quarantine list
  pnpm aiqa quarantine review                # who has passed 10 runs in a row
  pnpm aiqa quarantine review --apply        # release them
  ```

- The normal UI run leaves quarantined tests out (and any test tagged `@quarantine`), so they cannot
  fail the build.
- `pnpm test:quarantine` runs only them, recorded in the run history as suite `ui-quarantine`. CI
  runs it as a separate job that never fails the pipeline (GitHub Actions `quarantine` job, the
  Jenkins "Quarantined tests" stage, marked unstable at worst).
- In Allure they sit in their own category, "Quarantined: known flaky, not blocking", so a held
  failure is not mistaken for a new one.
- A test is released after 10 green runs in a row (`releaseAfter` per test). Releasing is a
  reviewed change to `quarantine.json`, like adding.

## In CI

|                 | GitHub Actions                                                | Jenkins (Windows)                                      | Azure DevOps (Windows)                                        |
| --------------- | ------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| Suites          | UI, API, data, contract, web app, mobile (fake driver), k6    | UI, API, data, k6, mobile (when on); agents nightly    | UI, API, data, k6 and mobile (nightly)                        |
| Allure report   | the `allure` job, artifact `allure-report`                    | build artifacts `reports/allure/report`, plugin link   | run artifact `allure-report`                                  |
| Summary         | the job summary of the `allure` job                           | `reports/allure/summary.md` in the artifacts           | the run's **Summary** tab                                     |
| History kept in | the Actions cache                                             | the job's workspace                                    | `AIQA_ALLURE_HISTORY` on the agent (the workspace is cleaned) |
| Report hub      | artifact `report-hub`                                         | build artifacts `reports/hub`                          | run artifact `report-hub`                                     |
| Sample report   | GitHub Pages, from `main`: `/allure-report/` on the docs site | the Allure plugin's link on each build, when installed | —                                                             |

The agent evals need a model, so they run in Jenkins' agents nightly job, which builds an Allure
report of its own. To read a downloaded report, unzip it and run `pnpm report:serve <folder>`.

**A failure traced to its logs, in CI.** Run the CI workflow by hand (Actions › CI › Run workflow)
with **demo_failure** ticked: the data suite's demo test fails on purpose, and the run's Allure report
shows it under Product defect with the order service's log lines for its request id. The run is red
by design.

**Loki and Tempo.** The nightly Kubernetes workflow runs `pnpm k8s:trace`: it sends the order service
one request with its own request id and trace id, then finds the log line in Loki and the trace in
Tempo through Grafana, which is what the report's links open. On a laptop with the cluster up:
`pnpm k8s:trace`.

**Jenkins Allure plugin.** Manage Jenkins › Plugins › Available plugins › search "Allure" › install
"Allure" (3.0 or later); then Manage Jenkins › Tools › Allure installations › Add Allure, name
`allure`, tick "Install automatically" and keep the version policy "Recommended Allure 3" (the plugin
also installs the Node.js it needs; our results are Allure 3), Save. The next build shows an "Allure
Report" link and a trend graph. Without the plugin the pipeline skips that step with a message.

**Azure DevOps report tab.** The Summary tab carries the report's summary without any extension. A
tab with the full report needs a Marketplace extension that publishes Allure reports, installed by an
organisation admin (Organization settings › Extensions › Browse marketplace); until then the full
report is the run's `allure-report` artifact.
