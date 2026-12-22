# SDLC and STLC

Chapter-template: v1

## About this chapter

- **Read time:** 25 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [Manual testing basics](02-manual-testing-basics.md)
- **Learning objectives:** by the end you can
  - name the stages software goes through, from idea to release ([SDLC](../glossary.md#sdlc));
  - name the stages of testing inside it ([STLC](../glossary.md#stlc)), and what each produces;
  - say where testing starts in this [repository](../glossary.md#repository)'s own workflow.

## Concept: the software development life cycle (SDLC)

### What it is

The **SDLC** (software development life cycle) is the series of stages a piece of software goes
through: plan, gather requirements, design, build, test, release, and maintain.

### Why we need it

Without agreed stages, people build the wrong thing, skip testing, or release before anyone has
checked. The stages say who does what, and when a piece of work is ready for the next step.

### Simple explanation

Someone has an idea (plan). The team writes down what it must do (requirements). They decide how
(design), write it (build), check it (test), give it to users (release), and fix and improve it
afterwards (maintain).

### Analogy

Building a house: decide you want one, agree the rooms with the owner, draw the plans, build,
inspect, hand over the keys, repair the roof later. Software differs in one important way: it is
cheap to change, so teams go round the cycle many times, in small steps.

### Diagram

```mermaid
flowchart LR
  P[Plan] --> R[Requirements] --> D[Design] --> B[Build] --> T[Test] --> L[Release] --> M[Maintain]
  M -. feedback .-> P
```

### Real-world example

A ride app wants tipping. Product managers plan it and write a requirement ("a rider can tip 0 to
50 % after a ride"). Designers draw the screen, developers build it and testers check it. It is
released to 5 % of users first, and their complaints feed the next version.

### Enterprise and production example

Two common models: **[Waterfall](../glossary.md#waterfall)** runs each stage once, in order, for the whole project (common where
rules demand full documents first, such as some banking or medical systems). **[Agile](../glossary.md#agile)** runs the whole
cycle in short **[sprints](../glossary.md#sprint)** of one to four weeks, releasing small pieces often. Most teams today are
agile, with **[CI](../glossary.md#ci)/[CD](../glossary.md#cd)** (continuous integration and delivery: every change is built and tested
automatically) running the test stage many times a day.

### In this repository

Each change here goes round a small cycle. A roadmap item is the plan and requirement; a branch with
the code is the build. The CI checks in [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml) are the test, and a merge to
`main` is the release. [`docs/STATUS.md`](../../STATUS.md) records what each cycle delivered.

### When to use it and when not to

- Use a clear cycle on any work more than one person relies on.
- Do not follow a heavyweight model for a one-hour script; the stages still exist, they are just quick.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                                          |
| ------------------------------------------------- | ------------------------------------------------------ |
| Everyone knows what is next and what "done" means | Followed rigidly, it slows small changes               |
| Testing has a place, so it is not skipped         | Waterfall finds requirement mistakes late, when costly |

### Common mistakes

1. Treating "test" as a stage that starts only after "build". Testers can review requirements and
   designs too, which is where the cheapest [bugs](../glossary.md#bug) are found.

### Best practices

- Agree a **[definition of done](../glossary.md#definition-of-done)** (the checks a piece of work must pass) before building starts.
- Keep cycles small, so feedback arrives in days, not months.

### Production recommendations

Release gradually (to a few users first), watch the live system, and be able to undo a release
quickly. Maintenance is a stage, not an afterthought.

### Told three ways

- **To a junior engineer:** plan, requirements, design, build, test, release, maintain; then round again.
- **To a senior engineer:** pick the model for the risk and the rules; shift testing left into
  requirements and design, and right into monitoring [production](../glossary.md#production).
- **In an interview:** "The SDLC is the stages from plan to maintenance. In agile teams it runs in
  short sprints, with CI running the test stage on every change, as the CI workflow in this
  repository does before anything merges."

### Questions

- **Interview:** What is the difference between Waterfall and Agile?
  <details><summary>Answer</summary>Waterfall runs each stage once for the whole project; agile
  repeats the whole cycle in short sprints.</details>
- **Coding:** Open `.github/workflows/ci.yml` and find the first test command it runs.
- **Scenario:** A bug in a requirement is found during release. Why is that expensive?
  <details><summary>Answer</summary>Design, code and tests built on it must all change.</details>

## Concept: the software testing life cycle (STLC)

### What it is

The **STLC** (software testing life cycle) is the series of testing stages inside the SDLC:
requirement analysis, test planning, [test case](../glossary.md#test-case) design, environment set-up, test execution, and test
closure.

### Why we need it

Testing has its own work to plan. Without it, tests are written in a rush, run on the wrong set-up,
and nobody knows when testing is finished.

### Simple explanation

Read the requirement and ask questions (analysis). Decide what to test and how (planning). Write
the cases (design). Get a place to run them (environment). Run them and report bugs (execution).
Summarise what was tested and what is left (closure).

### Analogy

A school exam: read the syllabus, decide which topics carry most marks, write the questions, book the
hall, sit the exam, mark it and report the results.

### Diagram

```mermaid
flowchart LR
  A[Requirement analysis] --> P[Test planning] --> D[Test case design] --> E[Environment set-up] --> X[Execution] --> C[Closure]
  X -- bugs --> Dev[Developers fix] --> X
```

### Real-world example

For the tipping feature, testers ask "can a tip be zero?" (analysis). They decide to test amounts
and payment failures (planning), and write cases with [boundary values](../glossary.md#boundary-value-analysis) (design). They get a
test account with a fake card (environment) and run the cases (execution). Then they report
"tested; 2 bugs open, low risk" (closure).

### Enterprise and production example

Each stage has an output that others can check: a **test plan** (scope, risks, schedule), test cases,
an environment that matches production, [bug reports](../glossary.md#bug-report), and a **test summary report**. Entry and exit
criteria say when a stage may start and when it is finished ("all critical cases pass").

### In this repository

The [`story-to-test-plan`](../../../ai-kit/prompts/story-to-test-plan.prompt.md) prompt and the
`test-planner` agent in [`ai-kit/agents`](../../../ai-kit/agents) turn a user story into a risk-based
plan (planning and design). [`infrastructure/docker/stack.compose.yml`](../../../infrastructure/docker/stack.compose.yml)
is the environment: `pnpm stack:up` starts it. CI is execution; the [HTML](../glossary.md#html) and Allure reports are the
closure.

### When to use it and when not to

- Use the full cycle for a release or a large feature.
- For a small fix, the stages shrink to minutes, but you still check the environment and report.

### Advantages and disadvantages

| Advantages                                                                      | Disadvantages                                           |
| ------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Testing is planned, so effort goes where risk is                                | Can become paperwork if every output is a long document |
| Clear [exit criteria](../glossary.md#exit-criteria): you know when you are done | Needs time agreed in the project plan                   |

### Common mistakes

1. Starting execution in an environment that differs from production (old data, missing service),
   then reporting "bugs" that are set-up problems.
2. No closure: nobody records what was not tested.

### Best practices

- Write down entry and exit criteria in one or two lines each.
- Keep the plan short: scope, out of scope, risks, environments, who.

### Production recommendations

Automate the environment, as the Docker stack here does, so every run starts the same way. Keep the
closure report with the release, so an auditor or a later team can see what was checked.

### Told three ways

- **To a junior engineer:** understand, plan, write, set up, run, report.
- **To a senior engineer:** each stage has entry and exit criteria and an output; automate the
  environment and execution, keep analysis and planning human.
- **In an interview:** "The STLC runs from requirement analysis through planning, design,
  environment, execution and closure. I make the environment repeatable, here with Docker Compose,
  and keep a short closure note of what was and was not tested."

### Questions

- **Interview:** What are entry and exit criteria?
  <details><summary>Answer</summary>The conditions for a testing stage to start, and to count as
  finished.</details>
- **Coding:** Run `pnpm stack:up`. Which STLC stage did you just do?
  <details><summary>Answer</summary>Environment set-up.</details>
- **Scenario:** A tester says "done" but cannot say what was not tested. Which stage was skipped?
  <details><summary>Answer</summary>Closure.</details>

## Exercises

1. Draw the SDLC for an app you use, and mark where you would test.
2. Write entry and exit criteria for testing a login page.

## Hands-on lab

Open a merged [pull request](../glossary.md#pr) in this repository on [GitHub](../glossary.md#github). Find its plan (the description), its build
(the changed files), its tests (the checks) and its closure (the "Checks run" section).

## Mini project

Write a one-page test plan for the SauceDemo checkout: scope, out of scope, risks, environment,
entry and exit criteria.

## Quiz

1. Name the STLC stages in order. <details><summary>Answer</summary>Analysis, planning, design, environment, execution, closure.</details>
2. Where can testing start in the SDLC? <details><summary>Answer</summary>At requirements: review them.</details>
3. What is a sprint? <details><summary>Answer</summary>A short agile cycle of one to four weeks.</details>

## Flashcards

| Front         | Back                                                        |
| ------------- | ----------------------------------------------------------- |
| SDLC          | Plan, requirements, design, build, test, release, maintain  |
| STLC          | Analysis, planning, design, environment, execution, closure |
| Exit criteria | When a stage counts as finished                             |
| CI/CD         | Every change built and tested automatically                 |

## Summary

The SDLC is how software is made; the STLC is how it is tested inside that. Start testing at
requirements, keep each stage's output short, and always close with what was not tested.

## Revision

In a week, recite both cycles from memory and give one output for each STLC stage.

## See also

- [Writing a test case](04-writing-a-test-case.md), next.
- [Test strategy](../../test-strategy.md); [CI, observability and Kubernetes](../10-ci-and-platform.md).
