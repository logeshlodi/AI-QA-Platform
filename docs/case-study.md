# Case study: an AI-assisted test platform that a reviewer can check

AI-QA-Platform is one person's answer to a question QA teams keep asking: where can AI take work off
a test team without making its results less trustworthy? It is a Playwright and TypeScript monorepo
that tests public practice sites (SauceDemo, Restful-Booker) and its own order service, runs in
Jenkins, Azure DevOps and GitHub Actions, and adds self-healing, AI agents and retrieval on top. Every
number on this page comes from a script or a written-up run, and the page says which.

## The problem

A test suite that grows meets the same costs everywhere:

- **Locators break.** A renamed button fails dozens of specs, and someone spends the morning finding
  the new selector.
- **Failures need a verdict.** Each red test has to be read and called a product bug, a test bug, a
  flaky test or a broken environment before anyone can act on it.
- **Test cases wait to be automated.** Written cases pile up faster than people turn them into specs.
- **AI tools are hard to trust.** A model that heals a locator or files a bug can hide a real
  regression or invent one, and a hosted model sends page content outside and costs money per call.

## The approach

Four decisions shape everything else. Each is an architecture decision record in [`adr/`](adr).

1. **AI is optional, local and checked** ([ADR 0004](adr/0004-ai-optional-local-and-checked.md)).
   The suites run green with no model. The default model runs on the same laptop through Ollama, and
   every model answer is validated: a healed locator by the same check as a rule-based one, generated
   data by its schema, a generated spec by type-checking and three passing runs.
2. **Rules first, the model only when they are unsure**
   ([ADR 0014](adr/0014-agents-rules-first-on-the-ai-sdk.md)). Each agent answers in plain code when
   one clear signal decides, and asks the model only for the rest. That keeps most answers fast,
   repeatable and explainable.
3. **Healing never rewrites source code** ([ADR 0003](adr/0003-healing-never-rewrites-source.md)).
   A heal must match exactly one element and score above a threshold; everything else is a recorded
   refusal. A heal becomes a page-object patch in a pull request that a person approves.
4. **Every agent has an eval with a gate.** Labelled cases, a pass mark, and a model judge that is
   trusted only when it scores a known good sample above the gate and a known poor one below it. A
   nightly Jenkins job reruns them on the laptop.

Integrations follow the same rule: Jira, Azure Boards, TestRail, Xray, Zephyr Scale, Slack, Teams and
e-mail are tested against recorded responses, and every write starts as a dry run
([ADR 0022](adr/0022-integrations-dry-run-first.md)).

## The numbers

<!-- figures:start (pnpm case-study writes this part) -->

### What the repository holds

Counted from the files git tracks, each time the docs site is built.

| Part                                     | Count                             |
| ---------------------------------------- | --------------------------------- |
| Packages and apps in the monorepo        | 25 packages, 4 apps               |
| Playwright spec files                    | 221                               |
| Unit test files (Vitest)                 | 267                               |
| Architecture decision records            | 23                                |
| Learning guides and interview questions  | 18 guides, 146 questions          |
| GitHub Actions workflows, and jobs in CI | 16 workflows, 28 jobs in `ci.yml` |

### Rules first, the model only when they are unsure

The Triage agent's rules, run with no model on its 34 labelled failures, decided 27 and got 27 of those right. The other 7 go to the model.

### Measured on the laptop

A local model on the laptop CPU through Ollama, or the stack in Docker and kind. Each row is copied from the section of `docs/STATUS.md` that writes the run up.

| What                                                          | Result                                                                               | Model                                             | When                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------- | -------------------- |
| Triage agent eval, 30 labelled failures                       | 28 of 30 (93%), gate 80%                                                             | qwen2.5-coder:7b, CPU                             | 20 to 22 Nov 2026    |
| Flaky hunter eval, likely cause of 8 flaky tests              | 8 of 8, gate 75%                                                                     | qwen2.5-coder:7b, CPU                             | 20 to 22 Nov 2026    |
| Accessibility agent eval, priority of 10 axe findings         | 9 of 10, gate 80%                                                                    | qwen2.5-coder:7b, CPU                             | 20 to 22 Nov 2026    |
| API tester eval, model cases the OpenAPI document allows      | 11 of 11, gate 80%                                                                   | qwen2.5-coder:7b, CPU                             | 20 to 22 Nov 2026    |
| Generator eval, generated spec passes 3 runs in a row         | passed (1 of 1)                                                                      | qwen2.5-coder:7b, CPU                             | 20 to 22 Nov 2026    |
| All nine agent evals on a second model                        | same score on six agents, two to three times faster on most; generator 0 of 1        | qwen3:8b, thinking off, CPU                       | 23 Nov 2026          |
| Model judge, run reporter and planner                         | 4.55 and 4.13 of 5, judge trusted, every agent above its gate                        | qwen2.5-coder:7b judged by qwen3:8b               | 30 Nov to 1 Dec 2026 |
| Mutation score of the unit tests                              | 74.6%                                                                                | no model                                          | 30 Nov 2026          |
| Chaos: Kafka's pod killed while 300 orders arrive             | 7 of 300 orders never decided before the fix; 300 of 300 after it                    | no model, kind on Docker Desktop                  | 14 Dec 2026          |
| k6 smoke through the order service                            | 61 of 61 orders confirmed, 0 failed requests; Grafana p95 49.7 ms against k6's 46 ms | no model                                          | 23 Nov 2026          |
| Fast judge over every agent, timed against 20 minutes         | 56.8 minutes, goal missed; judge trusted on 6 of 6 rubrics                           | qwen2.5-coder:7b judged by qwen3:8b, thinking off | 23 Dec 2026          |
| Generator eval on a second model, spec passes 3 runs in a row | passed on its second attempt, after the check learned to explain dropdown text       | qwen3:8b, thinking off, CPU                       | 24 Dec 2026          |

### To be measured

These need the laptop, and stay here until their run is written up in `docs/STATUS.md`.

| What                                                                                                                   | Run                                                       |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Our healer against Playwright's, on the same broken locators                                                           | `pwsh scripts/healer-comparison.ps1`                      |
| Test case to automation, 20 labelled test cases (target 15 of 20)                                                      | `pnpm aiqa agents eval automate --record`                 |
| KPI benchmarks from the laptop's own history: healing success rate, mean triage time, flaky reduction since quarantine | the KPI page of the web app, after a week of nightly runs |

<!-- figures:end -->

## What testing the platform found

Running the suites against real services found real problems, each written up in
[`STATUS.md`](STATUS.md):

- **Lost orders under failure.** Killing Kafka's pod while 300 orders arrived left 7 of them never
  decided, because the broker kept its log inside the pod. Kafka now keeps it on a volume, and the
  same experiment loses none.
- **A Keycloak consent race.** Two first-time consents at once for the same person and client left
  duplicate rows, after which every approval failed with a 500. The realm now imports that consent.
- **A small model's blind spot.** `qwen3:8b` wrote specs that called page-object methods that do not
  exist. Generated specs are now type-checked before they run. Its next specs compiled but skipped
  the sign-in, so the generator is now told to repeat the setup a scenario takes for granted.
- **A slow eval was the agent's fault, not the model's.** The API tester asked for every operation's
  cases in one answer, which a CPU model could not finish in 15 minutes. Asking once per operation
  took it from timing out to 11 of 11.

## What it does not do yet

- The model figures come from one laptop CPU and two small open models. A hosted model is supported
  behind the same switch ([ADR 0023](adr/0023-hosted-providers-behind-the-switch.md)) and has not
  been measured.
- The rows under "To be measured" wait for their laptop runs, and the integrations wait for one run
  each against a real account.
- What the platform leaves out on purpose is in
  [ADR 0017](adr/0017-what-the-platform-leaves-out.md).

## See it

- [The live demo](https://logeshlodi.github.io/AI-QA-Platform/demo/): the web app's dashboard, runs,
  heal audit, agent runs and KPIs on recorded data, with no sign-in.
- [Sample outputs](samples/README.md): what each command writes, from the same recorded data.
- [The architecture PDF](https://logeshlodi.github.io/AI-QA-Platform/architecture.pdf), and the
  [architecture pages](architecture.md) it is printed from.
