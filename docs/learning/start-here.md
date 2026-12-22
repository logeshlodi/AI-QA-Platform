# Start here

This repository is large: twenty-odd packages, two demo apps, four CI systems. Nobody needs all of
it on day one. Pick the line below that sounds most like you, read what it says to read first, and
skip what it says to skip until later. Every path ends at the same place: the
[learning path](README.md), stop by stop.

Whatever your path, keep two things open beside you:

- the [folder and file guide](repo-guide/README.md), which says for every folder why it exists,
  what it holds and what calls it (it is generated when the docs site builds: run
  `pnpm learning:guide` to make it locally);
- the [cheat sheet](../cheat-sheet.md), for commands you will type often.
- the [glossary](glossary.md), for any word you do not know yet.

## Which path is yours?

| You are…                                   | Start with                                  | Then                   |
| ------------------------------------------ | ------------------------------------------- | ---------------------- |
| A school or college student                | [Student](#school-or-college-student)       | Stops 1–6              |
| A fresher in your first testing job        | [Fresher](#fresher)                         | Stops 1–8              |
| A manual tester moving to automation       | [Manual tester](#manual-tester)             | Stops 1–7, then 10     |
| An automation engineer (Selenium or other) | [Automation engineer](#automation-engineer) | Stops 4–19, any order  |
| An architect or test lead                  | [Architect](#architect-or-test-lead)        | The decisions, then 12 |

## School or college student

You know a little programming, perhaps none of testing.

- **Read first:** [Level 0](level-0/README.md), ten chapters that assume nothing, then
  [what this project solves](../../README.md#what-problem-does-this-solve).
- **Run first:** the Quick start in the [README](../../README.md#quick-start-windows-cmd-macos-linux),
  then [your first test in 15 minutes](first-test-in-15-minutes.md).
- **Then:** learning-path stops 1 to 6, one a week, with each stop's lab in
  [`packages/examples`](../../packages/examples).
- **Skip for now:** Kubernetes, load testing, contracts, the AI agents and everything under
  `infrastructure/`. They make sense after stop 6.

## Fresher

You have a job, a laptop and a codebase you did not write.

- **Read first:** the [walkthrough](../walkthrough.md), then [framework design](03-framework-design.md):
  most of your first week is reading fixtures and page objects.
- **Run first:** [your first test in 15 minutes](first-test-in-15-minutes.md), then `pnpm test:smoke`;
  break one locator on purpose and read the failure and its trace.
- **Then:** stops 1 to 8. Do every lab without opening its solution.
- **Skip for now:** the CI files other than `.github/workflows/ci.yml`, the payments package,
  and the RAG and agent packages.

## Manual tester

You know how to find bugs and write test cases; code is the new part.

- **Read first:** [Level 0](level-0/README.md) chapters 6 to 9 (terminal, Git, JavaScript,
  TypeScript); skim 1 to 5 to see your existing skills named. Then [locators](01-locators.md): a locator is how code "sees" a page.
- **Run first:** `pnpm test:smoke`, then the first lab in `packages/examples/labs`.
- **Then:** stops 1 to 7, then stop 10 (contracts). The `testcase-to-automation` skill turns one of
  your manual cases into a spec you can compare with your own steps.
- **Skip for now:** TypeScript generics, mobile, performance and Kubernetes.

## Automation engineer

You have written Selenium, Cypress or Playwright suites before.

- **Read first:** [migrating from Selenium](../migration-from-selenium.md) if that is your background,
  then [`docs/architecture.md`](../architecture.md) and `AGENTS.md`, the rules every change follows.
- **Run first:** `pnpm test:shuffle` (random order, in parallel), then `pnpm stack:up && pnpm test:data`.
- **Then:** stops 4 to 19 in the order your work needs them; stops 8, 13, 15 and 17 are the AI ones.
- **Skip:** stops 1 to 3 unless a lab shows a gap.

## Architect or test lead

You decide what a team builds, and you have to defend it.

- **Read first:** [`docs/architecture.md`](../architecture.md) and the decision records in
  [`docs/adr`](../adr): each says what was chosen, what it costs and what was rejected.
- **Then:** [enterprise readiness](../enterprise-readiness.md), [enterprise deployment](../enterprise-deployment.md),
  the [threat model](../threat-model.md) and stop 12 (CI, observability and Kubernetes).
- **Run:** `pnpm k8s:up && pnpm k8s:test data` to see the suite as Kubernetes Jobs.
- **Skip:** the labs, unless you want to check what the team will be asked to learn.

## When you are stuck

Read [troubleshooting](../troubleshooting.md) and the [FAQ](../faq.md) first. If a command fails,
the error message names the rule it broke and the fix: that is how this repository writes errors.
