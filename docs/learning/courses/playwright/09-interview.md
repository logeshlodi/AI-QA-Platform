# Playwright 9: the interview

Chapter-template: v1

## About this chapter

- **Read time:** 50 minutes, plus practice
- **Difficulty:** All levels
- **Prerequisites:** chapters 1 to 8 of this course
- **Learning objectives:** by the end you can
  - answer a concept question in three or four sentences, with an example from a real project;
  - work through a scenario or debugging question out loud, in a clear order;
  - design a [Playwright](../../glossary.md#playwright) framework on a whiteboard and defend each choice.

The chapter ends with a question bank of 45 questions with answers, from beginner to architect, drawn
from chapters 1 to 8.

## Concept: answering a concept question

### What it is

A concept question asks what something is or why it exists: "What is auto-waiting?", "Why use
[fixtures](../../glossary.md#fixture)?". A good answer has three parts: **what it is**, **why it matters**, and **an example you
have used**.

### Why we need it

Interviewers hear many memorised definitions. The example is what shows you have used the thing and
understood its limits. It also turns a one-line answer into a conversation you can steer.

### Simple explanation

Use this shape, in under a minute:

1. **Define** it in one sentence.
2. **Why:** the problem it solves, or what goes wrong without it.
3. **Example:** where you used it, with one concrete detail.
4. **Limit:** one thing it does not do, or a trade-off.

"Auto-waiting means Playwright checks that an element is attached, visible, stable, enabled and
receives events before acting. Without it, tests need sleeps and become [flaky](../../glossary.md#flaky-test). In my framework there
are no sleeps; a lint rule bans `waitForTimeout`. It does not wait for your business state, so I still
assert on what the user sees."

### Analogy

A good museum label: what the object is, why it matters, one story about it, and what is still not
known. Visitors remember the story.

### Diagram

```mermaid
flowchart LR
  D[Define: one sentence] --> W[Why it matters]
  W --> E[Example: where you used it]
  E --> L[A limit or trade-off]
```

### Real-world example

Two candidates are asked about [page objects](../../glossary.md#page-object). One recites a definition. The other says what they hold,
why the team adopted them, how a redesign changed one file instead of 50 tests, and that they never
put [assertions](../../glossary.md#assertion) in them. The second gets the follow-up questions.

### Enterprise and production example

Senior interviews look for trade-offs and decisions: "when would you not use it?", "what did it cost
you?". Answers that mention a decision record, a measurement or a failure you learned from stand out.

### In this repository

Every concept in chapters 1 to 8 has a "Told three ways" section; its third line is an interview
answer in this shape, with an example from this [repository](../../glossary.md#repository). `pnpm aiqa quiz --topic locators` (and the
other topics) asks interview questions and names the files that answer them.

### When to use it and when not to

- Use the shape for every "what is" and "why" question.
- Do not pad a simple question; if the answer is one word, give it, then offer the example.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                                 |
| ---------------------------------------------- | --------------------------------------------- |
| Short, complete answers that invite follow-ups | Sounds rehearsed if every answer is identical |
| The example proves experience                  | Needs real examples, prepared in advance      |

### Common mistakes

1. Long answers with no example.
2. Examples with no detail ("I used it in my project").
3. Claiming something is perfect: every tool has a limit.

### Best practices

- Prepare one example per core concept from your own work, or from this repository's specs.
- Say "I do not know, but here is how I would find out" when you do not know.

### Production recommendations

Keep a personal notes file of examples: the [bug](../../glossary.md#bug), the fix, the number it moved. Update it after each
project. It is your interview preparation and your record of impact.

### Told three ways

- **To a junior engineer:** define it, say why, give one example, name one limit.
- **To a senior engineer:** lead with the decision and its trade-off, back it with a measurement.
- **In an interview:** "Let me define it, then give you an example from my framework." Then do exactly that.

### Questions

- **Interview:** "What is a fixture?" Answer it in the four-part shape.
  <details><summary>Answer</summary>Something a test needs, set up and cleaned up for it. It replaces
  repeated hooks and always tears down. In my framework page objects and a signed-in session come in as
  fixtures. Worker-scoped ones must not hold state that tests change.</details>
- **Coding:** Write your four-part answer for "web-first assertions" in under 60 words.
- **Scenario:** You are asked about a tool you have never used. What do you say?
  <details><summary>Answer</summary>That you have not used it, what you know of it, and how you would
  learn it, compared with a tool you know.</details>

## Concept: answering a scenario or debugging question

### What it is

A scenario question describes a problem and asks what you would do: "A test passes locally and fails
in [CI](../../glossary.md#ci) one time in ten." A good answer is a **method**: gather evidence, form hypotheses, test them, fix
the cause, and prevent it coming back.

### Why we need it

These questions test judgement, not memory. The interviewer wants to see that you look before you
change, and that you fix causes rather than symptoms (a longer timeout, a retry).

### Simple explanation

Say these steps out loud:

1. **Reproduce:** run it many times (`--repeat-each`), in the same conditions (the CI image, workers).
2. **Evidence:** the [trace](../../glossary.md#trace) of a failure, the network and console, the error message.
3. **Classify:** is it the test (waits, [locators](../../glossary.md#locator)), the data (shared, missing), the order (hidden
   dependency), the environment (slow, down) or the product (a real bug)?
4. **Fix the cause**, then prove it: repeat-runs pass.
5. **Prevent:** a lint rule, a fixture, a monitoring check.

### Analogy

A doctor's visit. A good doctor asks, examines and tests before prescribing, and does not hand out
painkillers (a retry) for a broken bone.

### Diagram

```mermaid
flowchart LR
  R[Reproduce] --> E[Evidence: trace, network, console]
  E --> C{Classify}
  C --> T[Test] & D[Data] & O[Order] & EN[Environment] & P[Product]
  T & D & O & EN & P --> F[Fix the cause and prove it]
  F --> PR[Prevent it coming back]
```

### Real-world example

"Login fails in CI only." The candidate asks for the trace, sees a consent banner covering the button
in the CI region, adds a fixture that accepts it, and suggests a [smoke test](../../glossary.md#smoke-test) per region. That is a full
answer in two minutes.

### Enterprise and production example

Senior candidates are asked about scale: "200 tests became flaky after a release." Good answers group
the failures first (by error, by page, by time), find the shared cause, and talk about [quarantine](../../glossary.md#quarantine) and
communication while it is fixed.

### In this repository

The [flaky-test-investigation skill](../../../../ai-kit/skills/flaky-test-investigation/SKILL.md)
follows this method: reproduce, classify the cause (product, test, data, order, environment) from
traces and history, and propose the smallest honest fix. The labs in `packages/examples` are scenarios
with one planted cause each.

### When to use it and when not to

- For every "what would you do" and "how would you debug" question.
- Do not jump to a fix in the first sentence, even if you think you know it; say what you would check.

### Advantages and disadvantages

| Advantages                             | Disadvantages                                               |
| -------------------------------------- | ----------------------------------------------------------- |
| Shows method and judgement             | Takes longer than naming a quick fix                        |
| Works for problems you have never seen | Needs you to ask questions; some interviewers do not answer |

### Common mistakes

1. "I would add a retry" or "raise the timeout" as the first answer.
2. Not asking a single question about the situation.
3. Stopping at the fix, without saying how you would prevent it.

### Best practices

- Ask one clarifying question first ("is it always the same test?").
- Name the evidence you would look at, and what each possible result would tell you.

### Production recommendations

Write up real incidents in this shape (a short post-mortem): it turns your experience into stories you
can tell, and helps the team.

### Told three ways

- **To a junior engineer:** reproduce, look at the trace, find the cause, fix it, stop it coming back.
- **To a senior engineer:** group failures, classify causes, fix and prove, prevent with tooling, and
  communicate while you do it.
- **In an interview:** "First I would reproduce it with repeat runs in the CI image and open a failing
  trace. Then I classify the cause before changing anything."

### Questions

- **Interview:** "The suite went from 20 to 50 minutes this month." What do you do?
  <details><summary>Answer</summary>Compare run history to find which tests or projects grew, check
  timeouts being hit, workers and shards, and new slow tests; fix the biggest causes first.</details>
- **Coding:** Write the command to reproduce a flaky test 20 times with no retries.
  <details><summary>Answer</summary>`npx playwright test flaky.spec.ts --repeat-each=20 --retries=0`</details>
- **Scenario:** "A test fails only on Firefox." Your first three steps?
  <details><summary>Answer</summary>Run it in Firefox locally, open the trace, and compare with
  Chromium's trace step by step.</details>

## Concept: designing a framework on a whiteboard

### What it is

A design question asks you to build something: "Design a [test framework](../../glossary.md#test-framework) for an e-commerce site with a
web app, [APIs](../../glossary.md#api) and a mobile app." You are judged on how you gather requirements, structure the parts,
and explain the trade-offs.

### Why we need it

Senior, lead and architect roles are about decisions. A design question shows how you think about
scale, ownership, cost and risk, not only code.

### Simple explanation

Work in this order, and say each step:

1. **Requirements:** what must be tested (web, API, mobile, performance), by whom, how often, where (CI),
   and what "done" looks like.
2. **Test strategy:** the [pyramid](../../glossary.md#test-pyramid): what is tested at which level.
3. **Structure:** packages and layers (specs, fixtures, flows, page objects, clients, shared config).
4. **Running it:** projects, parallelism, sharding, environments, data per test.
5. **Feedback:** reports, traces, history, flaky tracking, alerts.
6. **Trade-offs:** what you chose not to do, and why.

### Analogy

An architect drawing a house. They ask how many people live there and what they need before drawing
walls, and they can say why the kitchen is where it is.

### Diagram

```mermaid
flowchart TB
  RQ[Requirements] --> ST[Strategy: the pyramid]
  ST --> SR[Structure: packages and layers]
  SR --> RU[Running: projects, workers, shards, data]
  RU --> FB[Feedback: reports, traces, history]
  FB --> TO[Trade-offs and what you left out]
```

### Real-world example

A candidate drew a monorepo with a web framework, an API framework and a shared package. Fixtures
injected page objects and clients. Three browsers ran on [pull requests](../../glossary.md#pr), real devices nightly,
and Allure kept the history. They then said they would not start with visual tests, because the design was
still changing weekly. That last sentence is what the panel remembered.

### Enterprise and production example

Architect interviews add governance: who owns which tests, and how standards are enforced. They ask
how a new team onboards, how costs (CI minutes, device grids) are controlled, and how AI-generated
tests are reviewed.

### In this repository

This repository is a worked answer. Read [the architecture overview](../../../architecture.md), the
framework diagrams in [`docs/architecture`](../../../architecture) and [the test strategy](../../../test-strategy.md).
[`AGENTS.md`](../../../../AGENTS.md) holds the governance, and the [ADRs](../../glossary.md#adr) in [`docs/adr`](../../../adr)
record each trade-off, including what was decided against.

### When to use it and when not to

- For every "design" and "how would you build" question.
- Do not draw boxes before asking about the requirements.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                                   |
| ---------------------------------------------- | ----------------------------------------------- |
| A clear order that covers what panels look for | Time runs out if you spend too long on one step |
| Trade-offs show seniority                      | Needs practice to keep it to 30 to 45 minutes   |

### Common mistakes

1. Starting with folder names.
2. Designing only the [UI](../../glossary.md#ui) part.
3. No trade-offs: everything is "best practice".

### Best practices

- Ask three or four requirement questions, then state your assumptions.
- Keep a simple diagram and talk through one test's journey from spec to report.

### Production recommendations

Practise on this repository: explain its design in 10 minutes, then defend one ADR you disagree with.

### Told three ways

- **To a junior engineer:** ask what must be tested, then draw specs, fixtures, page objects and clients.
- **To a senior engineer:** requirements, pyramid, packages and layers, running at scale, feedback,
  trade-offs and governance.
- **In an interview:** "Before drawing, can I ask what platforms and how often we release?" Then the six steps.

### Questions

- **Interview:** "Design a framework for a bank's web and mobile apps."
  <details><summary>Answer</summary>Requirements and risk first, then a pyramid with API tests for the
  rules. Shared page objects and screen objects, data per test, browsers on PRs and real devices
  nightly. Traces, history and audit evidence, and what you leave out.</details>
- **Coding:** Sketch the folder layout of the packages you would create.
- **Scenario:** "We have 3,000 flaky Selenium tests. Migrate or fix?"
  <details><summary>Answer</summary>Neither all at once: stop adding to the old suite, move the
  highest-value journeys first, delete tests that add nothing, and measure stability as you go.</details>

## Question bank

Answers are short on purpose: say them, then add an example of your own.

### Beginner

1. **What is a locator?** <details><summary>Answer</summary>A lazy, strict description of how to find an element, resolved each time it is used.</details>
2. **Which locator do you try first?** <details><summary>Answer</summary>`getByRole` with a name.</details>
3. **What is a strict-mode violation?** <details><summary>Answer</summary>Acting on a locator that matches more than one element.</details>
4. **What does Playwright wait for before a click?** <details><summary>Answer</summary>Attached, visible, stable, enabled, receives events.</details>
5. **What is a web-first assertion?** <details><summary>Answer</summary>`await expect(locator)…`, which retries until it matches or times out.</details>
6. **Why not `waitForTimeout`?** <details><summary>Answer</summary>A fixed wait is too long on fast days and too short on slow ones.</details>
7. **What does `test.only` do, and why ban it in CI?** <details><summary>Answer</summary>Runs only that test; `forbidOnly` fails the run so a forgotten one cannot skip the suite.</details>
8. **Name the four timeouts.** <details><summary>Answer</summary>Test, expect, action, navigation.</details>
9. **What is a project?** <details><summary>Answer</summary>A named group of settings, such as a browser or a device.</details>
10. **How do you open a trace?** <details><summary>Answer</summary>`npx playwright show-trace trace.zip`, or from the [HTML report](../../glossary.md#html).</details>
11. **What is codegen for?** <details><summary>Answer</summary>Recording clicks into code and suggesting locators, to review and improve.</details>
12. **Which browsers does Playwright drive?** <details><summary>Answer</summary>Chromium, Firefox and WebKit, plus branded Chrome and Edge as channels.</details>
13. **What is `baseURL` for?** <details><summary>Answer</summary>So tests use relative paths, and one setting changes the environment.</details>
14. **How do you run tests with a tag?** <details><summary>Answer</summary>`--grep @smoke`.</details>
15. **What is a page object?** <details><summary>Answer</summary>A class with one page's locators and user actions.</details>

### Intermediate

16. **Fixture or `beforeEach`?** <details><summary>Answer</summary>A fixture: lazy, scoped, always torn down, visible in traces.</details>
17. **Test or worker scope?** <details><summary>Answer</summary>Test by default; worker for expensive, read-only things.</details>
18. **What is an auto fixture?** <details><summary>Answer</summary>One that runs for every test without being requested.</details>
19. **How do you sign in once for many tests?** <details><summary>Answer</summary>A set-up project saves storage state; tests load it.</details>
20. **Several roles?** <details><summary>Answer</summary>One storage-state file per role, per worker if tests change the account.</details>
21. **May a page object assert?** <details><summary>Answer</summary>Only that the page has loaded; business checks stay in specs.</details>
22. **What does `trace: 'on-first-retry'` do?** <details><summary>Answer</summary>Records a trace for the retry of a failed test.</details>
23. **What does "flaky" mean in a report?** <details><summary>Answer</summary>Failed, then passed on retry, with no code change.</details>
24. **`route.fulfill` versus `route.continue`?** <details><summary>Answer</summary>Fulfil answers the request; continue sends it on, maybe changed.</details>
25. **Why register a route before `goto`?** <details><summary>Answer</summary>The request may be sent during navigation, before a late route exists.</details>
26. **What is a [HAR file](../../glossary.md#har)?** <details><summary>Answer</summary>Recorded traffic, replayed with `routeFromHAR`.</details>
27. **How do you test an API in Playwright?** <details><summary>Answer</summary>With the `request` fixture, through a client, validating bodies with a schema.</details>
28. **`request` or `page.request`?** <details><summary>Answer</summary>`page.request` shares the page's cookies.</details>
29. **How do you wait for a value outside the page?** <details><summary>Answer</summary>`expect.poll`.</details>
30. **What does `test.slow()` do?** <details><summary>Answer</summary>Triples that test's timeout.</details>

### Advanced

31. **What isolates parallel tests?** <details><summary>Answer</summary>A fresh browser context per test.</details>
32. **What is a test lock?** <details><summary>Answer</summary>Tests with the same lock name never run at the same time.</details>
33. **How do you find order dependencies?** <details><summary>Answer</summary>`--shuffle`, replayed by seed.</details>
34. **How do shards become one report?** <details><summary>Answer</summary>Blob reporter per shard, then `merge-reports`.</details>
35. **What can emulation not show?** <details><summary>Answer</summary>Real-device performance, hardware and [OS](../../glossary.md#os) quirks; use a device grid.</details>
36. **What does axe not check?** <details><summary>Answer</summary>Keyboard order, useful announcements, clarity of content, among others.</details>
37. **Why do visual baselines differ by machine?** <details><summary>Answer</summary>Font rendering differs by OS and browser; make and compare them in one image.</details>
38. **What is a component test?** <details><summary>Answer</summary>One component mounted alone in a real browser, tested state by state.</details>
39. **Performance check or load test?** <details><summary>Answer</summary>A performance check measures one user's page; a load test many users on the server.</details>
40. **How do you avoid flaky performance tests?** <details><summary>Answer</summary>Realistic budgets, one worker, history to watch drift.</details>

### Architect

41. **Name the layers of a framework.** <details><summary>Answer</summary>Specs, fixtures, flows, page objects and components, clients, shared config, reporting.</details>
42. **How do you enforce the rules?** <details><summary>Answer</summary>Written standards, lint rules, review checklists and CI gates.</details>
43. **How should [AI](../../glossary.md#ai) agents be allowed in the suite?** <details><summary>Answer</summary>Propose plans, tests and fixes in test environments; a person reviews and merges.</details>
44. **What should self-healing do when unsure?** <details><summary>Answer</summary>Refuse and report; never guess, never rewrite source on its own.</details>
45. **How do you control CI cost at scale?** <details><summary>Answer</summary>Run by risk (smoke everywhere, full in one engine), shard sensibly, cache installs, and run devices nightly.</details>

## Exercises

1. Write four-part answers for five beginner questions above, with your own examples.
2. Take one advanced question and turn it into a scenario question, then answer it with the method.

## Hands-on lab

Run `pnpm aiqa quiz --topic locators`, then `--topic waiting` and `--topic framework`. Answer each
question out loud before you reveal the answer, and open the files it names.

## Mini project

Record yourself (audio is enough) answering: one concept question, one scenario question, and a
10-minute framework design using this repository. Listen back and cut every sentence that adds nothing.

## Quiz

1. What are the four parts of a concept answer? <details><summary>Answer</summary>Define, why, example, limit.</details>
2. What is the first step for a debugging scenario? <details><summary>Answer</summary>Reproduce it.</details>
3. What comes first in a design question? <details><summary>Answer</summary>Requirements.</details>

## Flashcards

| Front           | Back                                                             |
| --------------- | ---------------------------------------------------------------- |
| Concept answer  | Define, why, example, limit                                      |
| Scenario answer | Reproduce, evidence, classify, fix, prevent                      |
| Design answer   | Requirements, strategy, structure, running, feedback, trade-offs |
| Not first       | "Add a retry", "raise the timeout"                               |

## Summary

Answer concept questions in four parts with a real example. Answer scenarios with a method, not a
quick fix. Answer design questions from requirements to trade-offs. Practise out loud, with this
repository as your worked example.

## Revision

The day before an interview: the flashcards here, the question bank's beginner and intermediate
sections, and one design run-through out loud.

## See also

- [Playwright 8: framework architecture, MCP and self-healing](08-architecture-mcp-healing.md).
- The course starts at [Playwright 1: locators, actions and assertions](01-locators-actions-assertions.md).
- [Showing your work](../../17-showing-your-work.md): portfolio and interview material.
