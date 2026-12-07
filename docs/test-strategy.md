# Test strategy and plan

The strategy behind the suites: what is tested, at which level, in what order of importance, and
when a build is good enough. It follows the shape of ISO/IEC/IEEE 29119-3 in a lean form: one page a
team can actually keep up to date.

## Scope

| In scope                                                                                           | Out of scope, and why                                                                        |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| The platform's own code: engines, agents, CLI, web app, scripts                                    | Third-party tools themselves (Playwright, k6, Kafka): pinned versions, upgraded deliberately |
| The order service, as the system under test: HTTP, gRPC, Kafka, RabbitMQ, Postgres, MongoDB        | Load or security testing of anything the repository does not own                             |
| Public demo sites, for browser and API technique (SauceDemo, The Internet, Restful-Booker, others) | The demo sites' own correctness: a site that is down skips, it does not fail                 |
| The Android demo app and ApiDemos on an emulator                                                   | iOS (no macOS runner yet; planned through a device cloud)                                    |

## Levels, and what each is for

| Level              | Tool                            | Checks                                                            | Speed            |
| ------------------ | ------------------------------- | ----------------------------------------------------------------- | ---------------- |
| Unit               | Vitest                          | engines, agents' rules, CLI, scripts: decisions in isolation      | seconds          |
| Mutation           | Stryker                         | that the unit tests notice small changes (87% today, break at 80) | minutes, weekly  |
| Component          | Playwright components           | the web app's React parts, a story per state, axe, screenshots    | a minute         |
| Contract           | Pact                            | consumers' expectations of the order service, HTTP and Kafka      | a minute         |
| API                | Playwright `request`            | REST, GraphQL, SOAP, schemas, auth refusals                       | a minute         |
| Integration (data) | Playwright, no browser          | the service with real databases and brokers                       | minutes          |
| End to end (UI)    | Playwright, three engines       | user journeys, accessibility, visual, browser features            | minutes, sharded |
| Mobile             | Playwright + Appium             | native and hybrid Android flows                                   | 10 to 15 minutes |
| Non-functional     | k6, Lighthouse, ZAP, Web Vitals | load, page quality, security, performance budgets                 | minutes          |
| AI                 | labelled evals, a judge model   | that each agent meets its pass mark                               | an hour, nightly |

Most checks sit low in this table, where they are fast and exact; the journeys at the top cover what
only a real browser can show. The platform's own code has a pyramid too: see
[the testing pyramid](testing-pyramid.md).

## Risk-based priorities

| Priority | What                                                                                       | Why                                                                  |
| -------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 1        | Money and stock in the order service: totals, stock reservation, no lost or doubled orders | wrong here means real loss; checked at unit, data and contract level |
| 2        | Authentication and authorisation: tokens, roles, refusals                                  | a gap is a security incident                                         |
| 3        | The engines' decisions: healing refuses when unsure, triage labels, flaky detection        | the platform's trust rests on them; mutation-tested                  |
| 4        | Main user journeys: sign in, browse, cart, checkout                                        | what users notice first                                              |
| 5        | Everything else, by how often it has failed (run history)                                  | `aiqa select` orders the run by that history                         |

## Entry and exit criteria

- **A change enters CI** when it passes lint, type-check and unit tests locally (the pre-commit hook
  formats and lints staged files).
- **A build is good** when every required job is green; a pass on retry counts as flaky and is
  listed, not hidden.
- **A phase of work is done** when all three CI systems are green on its commit, as the roadmap's
  delivery loop requires.
- **A release is ready** when the above holds and the release notes list what changed.

## Environments

| Environment    | Used for                                    | Data                        |
| -------------- | ------------------------------------------- | --------------------------- |
| Laptop         | development, Android, the laptop CI systems | per test, seeded            |
| Docker stack   | data, contract, load, security suites       | per test; deleted on stop   |
| kind cluster   | the same suites as Kubernetes Jobs          | per test; deleted on delete |
| GitHub runners | CI on every push                            | per test; runners are fresh |

## Quality metrics

| Metric                     | Source                                      | Watched for                          |
| -------------------------- | ------------------------------------------- | ------------------------------------ |
| Pass rate per suite        | run history                                 | drops between runs                   |
| Flaky tests                | run history, `aiqa flaky`                   | any test that flips on the same code |
| Duration per suite         | run history                                 | growth that is not new tests         |
| Mutation score             | Stryker, weekly                             | below 80% fails the job              |
| Agent accuracy and quality | nightly evals and judge                     | below each agent's gate              |
| Defect escape rate         | bugs found after a release ÷ all bugs found | planned, once issues are tracked     |
| Defect removal efficiency  | bugs found before release ÷ all bugs found  | planned, with the escape rate        |

## Flakiness controls

A flaky test is caught at three points, each cheaper than the one after it.

| Where          | What runs                                                                                                               | What fails it                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Pull request   | `changed-specs` job: only the specs the PR changed (`--only-changed`), three times each (`--repeat-each=3`), no retries | any failure in any of the three runs             |
| Push to `main` | UI shards with `--fail-on-flaky-tests`                                                                                  | a test that failed once and passed on retry      |
| Every test     | the auto `timeBudget` fixture (60 s default, `timeBudgetMs` option per test or file)                                    | over budget: an annotation; on `main`, a failure |
| Weekly         | `Playwright canary` workflow: journeys, smoke, patterns and features on Playwright's `next`                             | nothing blocks; a failure is next upgrade's work |

The time budget is a test option, so a slow test says so where it is written:

```ts
test.use({ timeBudgetMs: 120_000 }); // the PDF export renders a 40-page report
```

`AIQA_ENFORCE_TIME_BUDGET=1` turns the annotation into a failure; CI sets it on pushes to `main`, not on pull requests, so a slow new test is visible in review before it blocks anyone.
