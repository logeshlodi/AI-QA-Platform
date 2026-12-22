# The 60-day plan

A day-by-day schedule through the whole learning track: Level 0, the courses and the learning path,
with a lab or a command to run and a quiz to check yourself. Plan on about an hour a day. Days marked
**Revision** use the [revision pack](revision.md).

How to use it:

- **Read** the chapter first, then **do** the lab or run the command, then **check** with the quiz.
- Labs are in [`packages/examples/labs`](../../packages/examples/README.md): each has a spec with one
  planted mistake and a solution to compare with.
- The quiz is `pnpm aiqa quiz --topic <topic>` (add `--level beginner`, `intermediate`, `advanced`, `architect` or `principal`; `--review` for spaced repetition). Mark each
  answer honestly; the questions you miss come back in the next revision day.
- Fell behind? Skip nothing in Level 0 or the Playwright course; anything else can move a day.

## Weeks 1 and 2: foundations

| Day | Read                                                                                                | Do                                  | Check                                    |
| --- | --------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------- |
| 1   | [Software and testing](level-0/01-software-and-testing.md)                                          | Its exercises                       | Its quiz                                 |
| 2   | [Manual testing basics](level-0/02-manual-testing-basics.md)                                        | Its exercises                       | Its quiz                                 |
| 3   | [The SDLC and the STLC](level-0/03-sdlc-and-stlc.md)                                                | Its exercises                       | Its quiz                                 |
| 4   | [Writing a test case](level-0/04-writing-a-test-case.md)                                            | Write three test cases              | Its quiz                                 |
| 5   | [The bug life cycle](level-0/05-bug-life-cycle.md)                                                  | Write one bug report                | Its quiz                                 |
| 6   | [The computer and the terminal](level-0/06-computer-and-terminal.md)                                | Its lab                             | Its quiz                                 |
| 7   | [Git and GitHub](level-0/07-git-and-github.md)                                                      | Clone the repository, make a branch | Its quiz                                 |
| 8   | [JavaScript from zero](level-0/08-javascript-from-zero.md)                                          | Its exercises                       | Its quiz                                 |
| 9   | [TypeScript from zero](level-0/09-typescript-from-zero.md)                                          | Its exercises                       | Its quiz                                 |
| 10  | [Frameworks and concepts](level-0/10-frameworks-and-concepts.md)                                    | Run the five login styles           | Its quiz                                 |
| 11  | [Your first test in 15 minutes](first-test-in-15-minutes.md)                                        | Lab 00                              | `--topic framework --level intermediate` |
| 12  | [Playwright 1: locators, actions, assertions](courses/playwright/01-locators-actions-assertions.md) | Labs 02 and 03                      | `--topic locators`                       |
| 13  | [Playwright 2: the runner](courses/playwright/02-the-runner.md)                                     | `pnpm test:smoke`                   | `--topic framework`                      |
| 14  | **Revision**: the 30-minute revision of days 1 to 13                                                | Redo one lab without looking        | Questions missed so far                  |

## Weeks 3 and 4: Playwright and TypeScript

| Day | Read                                                                                                    | Do                             | Check                                |
| --- | ------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------ |
| 15  | [Playwright 3: fixtures, page objects, signing in](courses/playwright/03-fixtures-page-objects-auth.md) | Lab 05                         | `--topic framework`                  |
| 16  | [Playwright 4: debugging and reports](courses/playwright/04-debugging-and-reports.md)                   | Labs 01 and 04                 | `--topic waiting`                    |
| 17  | [Playwright 5: the network](courses/playwright/05-the-network.md)                                       | Lab 06                         | `--topic network`                    |
| 18  | [Playwright 6: at scale](courses/playwright/06-at-scale.md)                                             | `pnpm test:shuffle`            | `--topic framework`                  |
| 19  | [Playwright 7: quality checks](courses/playwright/07-quality-checks.md)                                 | `pnpm test:perf`               | `--topic performance`                |
| 20  | [Playwright 8: architecture, MCP, healing](courses/playwright/08-architecture-mcp-healing.md)           | `pnpm test:ui tests/healing`   | `--topic ai`                         |
| 21  | [Playwright 9: the interview](courses/playwright/09-interview.md)                                       | Answer 15 bank questions aloud | `--level intermediate --count 20`    |
| 22  | [TypeScript 1: types in depth](courses/typescript/01-types-in-depth.md)                                 | Its lab                        | Its quiz                             |
| 23  | [TypeScript 2: functions, objects, classes](courses/typescript/02-functions-objects-classes.md)         | Its lab                        | Its quiz                             |
| 24  | [TypeScript 3: async code and errors](courses/typescript/03-async-and-errors.md)                        | Its lab                        | Its quiz                             |
| 25  | [TypeScript 4: modules, generics, structure](courses/typescript/04-modules-generics-structure.md)       | Its lab                        | Its quiz                             |
| 26  | [The framework 1](courses/framework/01-design-start-up-fixtures.md)                                     | Its lab                        | `--topic framework --level advanced` |
| 27  | [The framework 2](courses/framework/02-reporting-ai-and-the-run.md)                                     | Its lab                        | `--topic framework --level advanced` |
| 28  | **Revision**: the 60-minute revision of days 12 to 27                                                   | Draw the framework from memory | Questions missed so far              |

## Weeks 5 and 6: APIs, data and the kinds of testing

| Day | Read                                                                                                                         | Do                                | Check                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | --------------------- |
| 29  | [API testing](04-api-testing.md)                                                                                             | Lab 07, `pnpm test:api`           | `--topic api`         |
| 30  | [Testing types 1: unit to end to end](courses/testing-types/01-functional-levels.md)                                         | `pnpm test:unit`                  | `--topic framework`   |
| 31  | [Contracts](08-contracts.md)                                                                                                 | `pnpm test:contract`              | `--topic contracts`   |
| 32  | [Data and messaging](06-data-and-messaging.md)                                                                               | `pnpm stack:up && pnpm test:data` | `--topic data`        |
| 33  | [Testing types 2: performance, load, chaos](courses/testing-types/02-performance-load-chaos.md)                              | `pnpm perf:load smoke`            | `--topic performance` |
| 34  | [Performance](07-performance.md)                                                                                             | `pnpm test:perf`                  | `--topic performance` |
| 35  | [Testing types 3: accessibility, security, visual, mobile](courses/testing-types/03-accessibility-security-visual-mobile.md) | Lab 08                            | `--topic security`    |
| 36  | [Security](09-security.md)                                                                                                   | `pnpm security`                   | `--topic security`    |
| 37  | [Web and component testing](12-web-and-component-testing.md)                                                                 | `pnpm test:components`            | `--topic framework`   |
| 38  | **Revision**: the 30-minute revision of days 29 to 37                                                                        | Explain the pyramid aloud         | Questions missed      |

## Weeks 6 to 8: the platform

| Day | Read                                                                                                         | Do                                  | Check               |
| --- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------- | ------------------- |
| 39  | [CI/CD 1: how a pipeline runs](courses/ci-cd/01-how-a-pipeline-runs.md)                                      | Read one run on the Actions tab     | `--topic platform`  |
| 40  | [CI/CD 2: four CI systems](courses/ci-cd/02-four-ci-systems.md)                                              | Its mini project                    | `--topic platform`  |
| 41  | [Docker 1: images, containers, Dockerfiles](courses/docker/01-images-containers-dockerfiles.md)              | Its lab                             | `--topic platform`  |
| 42  | [Docker 2: Compose, volumes, networks, registries](courses/docker/02-compose-volumes-networks-registries.md) | `pnpm stack:up`                     | `--topic platform`  |
| 43  | [Kubernetes 1: clusters, pods, Services](courses/kubernetes/01-clusters-pods-services.md)                    | `pnpm k8s:up`                       | `--topic platform`  |
| 44  | [Kubernetes 2: Jobs, config, storage, Playwright](courses/kubernetes/02-jobs-config-storage-playwright.md)   | `pnpm k8s:test data`                | `--topic platform`  |
| 45  | [CI, observability and Kubernetes](10-ci-and-platform.md)                                                    | `pnpm k8s:chaos`                    | `--topic platform`  |
| 46  | [Reporting 1: reports, evidence, trends](courses/reporting/01-test-reports.md)                               | `pnpm report:dashboard`             | `--topic framework` |
| 47  | [Reporting 2: logs, metrics, traces](courses/reporting/02-logs-metrics-traces.md)                            | Find one request in Loki and Jaeger | `--topic platform`  |
| 48  | **Revision**: the 60-minute revision of days 39 to 47                                                        | Draw the stack from memory          | Questions missed    |

## Weeks 8 and 9: AI for testers

| Day | Read                                                                                                | Do                                                                  | Check                  |
| --- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------- |
| 49  | [Self-healing and AI](05-self-healing-and-ai.md)                                                    | `pnpm test:ui tests/healing`                                        | `--topic ai`           |
| 50  | [AI 1: models, prompts, embeddings](courses/ai/01-models-prompts-embeddings.md)                     | Its mini project                                                    | `--topic ai`           |
| 51  | [AI 2: RAG, vector stores, agents](courses/ai/02-rag-vector-stores-agents.md)                       | `pnpm aiqa rag index`                                               | `--topic rag`          |
| 52  | [AI 3: evaluation, guardrails, hallucination](courses/ai/03-evaluation-guardrails-hallucination.md) | `pnpm agents:eval`                                                  | `--topic agents`       |
| 53  | [Testing AI features](13-testing-ai-features.md) and [Test agents](11-test-agents.md)               | `pnpm test:web`                                                     | `--topic ai`           |
| 54  | [RAG for testers](14-rag-for-testers.md) and [Agentic AI for testers](15-agentic-ai-for-testers.md) | `pnpm aiqa orchestrate --story docs/examples/sort-products.feature` | `--topic agents`       |
| 55  | [Integrations and delivery](16-integrations-and-delivery.md)                                        | `pnpm --filter @aiqa/integrations test`                             | `--topic integrations` |

## Week 9: interviews and your portfolio

| Day | Read                                                                                   | Do                                  | Check                          |
| --- | -------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------ |
| 56  | [Showing your work](17-showing-your-work.md)                                           | `pnpm case-study`                   | `--topic portfolio`            |
| 57  | [Playwright 9: the interview](courses/playwright/09-interview.md), question bank again | Answer 20 aloud, timed              | `--level advanced --count 20`  |
| 58  | Each course's "Told three ways: in an interview" sections                              | Record yourself answering five      | `--level architect --count 15` |
| 59  | **Revision**: the [interview-day revision](revision.md#interview-day-revision)         | A mock interview with a friend      | Every question missed so far   |
| 60  | Your notes from the 60 days                                                            | Pick the next topic to go deeper on | `--count 30`, all topics       |

## See also

- [The revision pack](revision.md).
- [Start here](start-here.md), for shorter paths by role.
