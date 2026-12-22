# Playwright 8: framework architecture, MCP and self-healing

Chapter-template: v1

## About this chapter

- **Read time:** 45 minutes
- **Difficulty:** Advanced to architect
- **Prerequisites:** chapters 1 to 7 of this course, in particular
  [Playwright 3: fixtures, page objects and signing in](03-fixtures-page-objects-auth.md)
- **Learning objectives:** by the end you can
  - explain the layers of an enterprise [Playwright](../../glossary.md#playwright) framework, and where each kind of code belongs;
  - say what Playwright [MCP](../../glossary.md#mcp) and Playwright's test agents do, and how to use them safely;
  - explain how a self-healing [locator](../../glossary.md#locator) works, and why it must never rewrite tests on its own.

## Concept: the architecture of a Playwright framework

### What it is

An enterprise framework is Playwright Test plus a few layers on top, each with one job:

| Layer                                                        | Holds                                                                         | Never holds                               |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------- |
| Specs                                                        | what the user does and what they must see                                     | selectors, waits, data creation           |
| [Fixtures](../../glossary.md#fixture)                        | everything a spec needs, set up and cleaned up                                | [assertions](../../glossary.md#assertion) |
| Flows                                                        | journeys across pages                                                         | business assertions                       |
| [Page objects](../../glossary.md#page-object) and components | locators and user actions                                                     | test data, credentials                    |
| Clients                                                      | one class per [API](../../glossary.md#api), one method per operation          | assertions, retries of writes             |
| Shared                                                       | configuration (checked with [zod](../../glossary.md#zod)), logging, test data | anything specific to one test             |
| Reporting                                                    | reporters, history, dashboards                                                | test logic                                |

### Why we need it

A suite of 20 tests can live in one folder. A suite of 2,000, owned by several teams and run in four
[CI](../../glossary.md#ci) systems, needs rules about where code goes. Otherwise every change breaks something unrelated, and
nobody can find anything.

### Simple explanation

A spec should read like the [test case](../../glossary.md#test-case) it came from:

```ts
test('a locked-out user is told why', async ({ loginFlow, loginPage }) => {
  await loginFlow.loginAs('lockedOut');
  await expect(loginPage.error).toContainText('Sorry, this user has been locked out.');
});
```

Everything else (how to sign in, where the button is, which site and settings) lives in the layers
below, and reaches the spec through fixtures.

### Analogy

A restaurant. The menu (specs) says what the guest gets. The waiters (fixtures) bring what each table
needs. The kitchen stations (page objects, clients) know how each dish is made. The manager's book
(configuration) holds the rules. Nobody cooks at the guest's table.

### Diagram

```mermaid
flowchart TB
  SP[Specs] --> FX[Fixtures: mergeTests]
  FX --> FL[Flows]
  FL --> PO[Page objects and components]
  FX --> CL[API clients]
  FX --> SH["Shared: env (zod), targets, logger, data"]
  SP -.-> RE[Reporters: HTML, Allure, history]
  PO --> PW[Playwright]
  CL --> PW
```

### Real-world example

A retailer merged three teams' suites. They agreed the layers, moved selectors into page objects, put
data creation into fixtures, and wrote the rules into a contributing guide. New tests became mostly
one-line steps on existing page objects.

### Enterprise and production example

Large frameworks are monorepos of packages: the browser framework, the API framework, shared
utilities, engines (healing, reporting, [AI](../../glossary.md#ai)), and the apps under test. Each package has its own tests.
Decisions are recorded in [ADRs](../../glossary.md#adr), and rules are checked by lint and review, not by memory.

### In this repository

- [Architecture: the framework](../../../architecture/framework.md) shows the components, the execution
  flow of one [UI](../../glossary.md#ui) run and the test data flow.
- `packages/playwright-framework/src` holds `fixtures`, `flows`, `pages`, `components`, `checks`,
  `healing` and `perf`; `packages/api-framework` the clients; `packages/shared` the configuration
  (`loadEnv`, a zod schema), targets, the logger and [quarantine](../../glossary.md#quarantine).
- [`AGENTS.md`](../../../../AGENTS.md) is the rule book: what each kind of file must and must not
  contain, enforced by eslint and the review skills.
- [Framework design](../../03-framework-design.md) is the shorter guide on the learning path.

### When to use it and when not to

- Use explicit layers once a suite has more than one contributor or more than a few dozen tests.
- Do not build every layer up front for a small suite; add each when it pays for itself.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                            |
| ---------------------------------------------- | ---------------------------------------- |
| Changes land in one place; tests stay readable | More files and indirection to learn      |
| Teams can own layers and packages              | Rules need enforcing, or the layers blur |

### Common mistakes

1. A "utils" folder that slowly holds everything.
2. Page objects that call APIs, assert outcomes and create data.
3. Configuration read with `process.env.X` all over the code, unchecked.

### Best practices

- One way in: specs import `test` and `expect` from the framework's fixtures.
- Check configuration once, at start-up, with a schema, and fail with the setting's name.
- Write the rules down and lint them.

### Production recommendations

Version the framework packages, record architecture decisions, keep a short "how to add a page, a
client, a fixture" guide, and review structure (the design-review skill here does).

### Told three ways

- **To a junior engineer:** specs say what; fixtures, flows and page objects say how; each in its own folder.
- **To a senior engineer:** layered packages with one entry point, configuration validated at
  start-up, rules enforced by lint and review.
- **In an interview:** "Specs read like test cases; fixtures inject flows, page objects, clients and
  configuration; page objects hold locators and actions only. Here it is a pnpm monorepo with the
  rules in AGENTS.md, configuration validated by zod, and the layers drawn in docs/architecture."

### Questions

- **Interview:** Where does test data creation belong?
  <details><summary>Answer</summary>In fixtures (through API clients or builders), so it is cleaned up
  and kept out of specs and page objects.</details>
- **Coding:** Read a required `BASE_URL` safely.
  <details><summary>Answer</summary>Parse `process.env` with a zod schema once (`z.object({ BASE_URL: z.url() })`)
  and import the parsed value.</details>
- **Scenario:** Every new test takes a day because people cannot find what exists. What do you change?
  <details><summary>Answer</summary>Clear layers and names, a "how to extend" guide, and a search or
  skill that finds the nearest existing example.</details>

## Concept: Playwright MCP and Playwright's test agents

### What it is

**MCP** (Model Context Protocol) lets an AI assistant use tools from another program.
**Playwright MCP** (`@playwright/mcp`) gives an assistant a browser: open pages, read the
accessibility tree, click, fill, mock the network, save state. **Playwright's test agents**
(planner, generator and healer) use a test-focused MCP server to plan tests, write them by replaying
steps in a real browser, and repair failing ones.

### Why we need it

An assistant that can only read code guesses what the page looks like. One that can open the page
checks every locator and assertion against the real thing before writing it.

### Simple explanation

1. **Planner:** explores a page from a seed test and writes a plan in Markdown.
2. **Generator:** replays each scenario of the plan in a browser and writes a spec, checking locators
   live.
3. **Healer:** replays a failing test, finds the element in the current page, patches the test and
   runs it again. If the feature itself is broken, it skips rather than forcing the test green.

A person reads every plan and every change before it is merged.

### Analogy

A new colleague who can use the app while writing the test, instead of writing it from a
description. They still hand you their work to review.

### Diagram

```mermaid
flowchart LR
  P[Planner] -->|plan.md| G[Generator]
  G -->|spec, checked live| R[Run]
  R -- fails --> H[Healer]
  H -->|patch or skip| R
  P & G & H --> MCP[playwright-test MCP server] --> B[Browser]
  R --> REV[Human review before merge]
```

### Real-world example

A team used the generator to turn 40 manual test cases into specs. Most needed small edits to use the
team's page objects. The time saved was real, and so was the review that caught two wrong assertions.

### Enterprise and production example

Companies allow agents to propose tests and fixes but not to merge them. They restrict MCP servers
to approved ones, keep secrets out of what the agent can see, and run generated specs through the
same lint, review and repeat-runs as human ones.

### In this repository

- [Playwright MCP](../../../playwright-mcp.md) describes the three MCP servers registered here:
  `playwright` (a browser, every capability on), `playwright-test` (Playwright's agents on this [repo](../../glossary.md#repository)'s
  specs) and `aiqa` (the platform's own data: runs, failures, [flaky tests](../../glossary.md#flaky-test), heal events).
- [Test agents: Playwright's and ours](../../11-test-agents.md) walks through planner, generator and
  healer in Claude Code, and the platform's own agents (`pnpm aiqa agents …`).
- Generated specs go through the "New and changed specs, three times each" CI job like any other.

### When to use it and when not to

- To explore a page, draft tests from a plan or a manual case, and suggest a fix for a broken locator.
- Not to merge anything unread; not with access to [production](../../glossary.md#production) data or real credentials.

### Advantages and disadvantages

| Advantages                                            | Disadvantages                                        |
| ----------------------------------------------------- | ---------------------------------------------------- |
| Locators and assertions checked against the real page | Output still needs a person's review                 |
| Fast first drafts from plans and manual cases         | An agent can "fix" a test by weakening its assertion |

### Common mistakes

1. Accepting a healer's patch that removes the failing assertion.
2. Letting generated specs bypass the house style (raw selectors, no page objects).
3. Giving an agent a signed-in session to a real customer account.

### Best practices

- Seed the agents with a spec that uses the framework's fixtures, so output follows the house style.
- Review the diff, then run the new spec several times before merging.

### Production recommendations

Allow-list MCP servers, keep agents in test environments only, log what they did, and treat their
output as a [pull request](../../glossary.md#pr) from a new colleague: reviewed, linted and repeat-run.

### Told three ways

- **To a junior engineer:** Playwright's agents plan, write and fix tests by using a real browser;
  you review what they write.
- **To a senior engineer:** MCP gives assistants a browser; planner, generator and healer work on the
  real page; govern them with allow-lists, test environments and review.
- **In an interview:** "Playwright MCP gives an assistant a browser, and the test agents plan, generate
  and heal using it, checking locators live. I seed them with our fixtures and review every change.
  Here three MCP servers are registered, and generated specs face the same repeat-run job as any other."

### Questions

- **Interview:** What does the healer do when the feature is really broken?
  <details><summary>Answer</summary>It skips the test instead of forcing it green, so a person looks.</details>
- **Coding:** Name the command that installs Playwright's agent definitions for Claude.
  <details><summary>Answer</summary>`npx playwright init-agents --loop=claude`</details>
- **Scenario:** A generated test passes but asserts nothing useful. Who should have caught it?
  <details><summary>Answer</summary>The reviewer; and a rule that every test asserts what a user would see.</details>

## Concept: AI self-healing locators

### What it is

A **self-healing** locator is one that, when it stops finding its element after a page change, finds
the same element another way. It does so by comparing the page with a saved **fingerprint** of the
element: its test id, role, accessible name, text, attributes and position.

### Why we need it

A renamed test id or a reworded button breaks many tests at once, although the feature works. Healing
tells you quickly which locator would work, so the fix is minutes, not an afternoon. Healing must not
hide real [bugs](../../glossary.md#bug), which is why the details matter.

### Simple explanation

1. While a locator works, the healer records the element's fingerprint.
2. When it finds nothing, strategies propose candidates: by test id, by role and name, by text, by
   attributes.
3. Each candidate is scored against the fingerprint. One clear winner above the threshold (0.75 here)
   and ahead of the runner-up by a margin is a heal. Several close ones are ambiguous and refused,
   unless a model breaks the tie. Nothing good enough is a refusal.
4. Then it depends on the mode. `off` is plain Playwright. `suggest`, the default, still fails the
   test, and the report names the locator that would work. `runtime` uses the healed locator for this
   run and logs it. Source files are never rewritten.

### Analogy

Finding a friend at a station after they changed their coat. You do not grab the first person in a
red hat. You check height, voice and face, and only call out when one person clearly matches. If two
people match equally, you phone them instead of guessing.

### Diagram

```mermaid
flowchart TB
  L[Locator finds nothing] --> S[Strategies propose candidates]
  S --> SC[Score each against the fingerprint]
  SC --> D{One clear winner over 0.75?}
  D -- yes --> M{HEAL_MODE}
  D -- several close --> T[Ambiguous: refuse, or a model breaks the tie]
  D -- none --> X[Refuse and report]
  M -- suggest --> SG[Fail, name the working locator]
  M -- runtime --> RT[Use it this run, log it]
```

### Real-world example

A redesign renamed 30 test ids. In suggest mode, every failing test's report named the locator that
would work. A developer updated six page objects in an hour, instead of debugging 120 failures.

### Enterprise and production example

Teams run healing in suggest mode in CI, and allow runtime mode only for non-blocking runs. Every heal
is recorded and reviewed, because a heal on the wrong element (a "Delete" that looks like "Remove") is
a bug the test now hides.

### In this repository

- [`packages/self-healing-engine`](../../../../packages/self-healing-engine): the engine "never returns
  a guess. It heals only when exactly one candidate is clearly best; otherwise it refuses."
- `strategies.ts` holds the strategies (test id, role and name, text, attributes, and an optional model
  as tie-breaker); `scoring.ts` the weights.
- `HEAL_MODE` is `off`, `suggest` (the default) or `runtime`; heal events are stored and exposed through
  the `aiqa` MCP server.
- The [locator-healing skill](../../../../ai-kit/skills/locator-healing/SKILL.md) repairs the page object
  once, by role and name, and records the change.
- [Self-healing and AI](../../05-self-healing-and-ai.md) is the shorter guide on the learning path.

### When to use it and when not to

- Suggest mode in CI, to turn broken-locator failures into one-line fixes.
- Runtime mode only where a red build costs more than a missed bug, and never silently.
- Not as a reason to write poor locators: good locators break far less often.

### Advantages and disadvantages

| Advantages                                  | Disadvantages                                 |
| ------------------------------------------- | --------------------------------------------- |
| Broken-locator failures fixed in minutes    | A wrong heal can hide a real bug              |
| Refuses when unsure; every outcome recorded | Needs a fingerprint first, from a passing run |

### Common mistakes

1. Runtime healing in the gate, so tests pass on the wrong element.
2. Never reviewing heal events.
3. Letting a tool rewrite source files without a pull request.

### Best practices

- Prefer suggest mode; review every heal like a code change.
- Fix the page object once, using a user-facing locator, rather than relying on healing next time.

### Production recommendations

Keep healing deterministic (rules first, a model only to break ties), log every decision with its
score, and never let it change source code outside a reviewed pull request.

### Told three ways

- **To a junior engineer:** when a locator breaks, the healer suggests the locator that would work;
  you fix the page object.
- **To a senior engineer:** fingerprint, strategies, scoring with a threshold and a margin, refusal
  when ambiguous, suggest mode by default, no source rewrites.
- **In an interview:** "Our healer fingerprints elements, scores candidates from four strategies, and
  heals only with one clear winner over 0.75; otherwise it refuses. By default it suggests the fix and
  the test still fails, and it never rewrites source. Heal events are stored and reviewable."

### Questions

- **Interview:** Why does suggest mode still fail the test?
  <details><summary>Answer</summary>So a person checks the heal and fixes the page object; a silent
  heal could be on the wrong element.</details>
- **Coding:** Run one spec with runtime healing.
  <details><summary>Answer</summary>`HEAL_MODE=runtime npx playwright test that.spec.ts`, or
  `test.use({ healMode: 'runtime' })` in the spec.</details>
- **Scenario:** Two buttons, "Remove" and "Delete", score the same. What should happen?
  <details><summary>Answer</summary>A refusal as ambiguous (or a model tie-break), never a guess.</details>

## Exercises

1. Draw this repository's framework layers from memory and put one file from each in its box.
2. List three things an AI agent must never be allowed to do in your test suite.

## Hands-on lab

Change the name in one locator of `inventory.page.ts`, run a spec that uses it, and read the healing
suggestion in the report. Then follow the healer steps in [Test agents](../../11-test-agents.md), and
compare the two fixes.

## Mini project

Write a one-page design for adding a new site to this framework: the page objects, fixtures, flows,
clients and configuration it needs, and where each goes.

## Quiz

1. Where do locators live? <details><summary>Answer</summary>In page objects and components.</details>
2. Name Playwright's three test agents. <details><summary>Answer</summary>Planner, generator, healer.</details>
3. What is the default `HEAL_MODE` here? <details><summary>Answer</summary>`suggest`.</details>

## Flashcards

| Front          | Back                                       |
| -------------- | ------------------------------------------ |
| Spec layer     | What the user does and sees, nothing else  |
| Playwright MCP | Gives an assistant a browser               |
| Test agents    | Planner, generator, healer                 |
| Fingerprint    | What the healer saved about an element     |
| Suggest mode   | Fail, and name the locator that would work |

## Summary

A framework is Playwright Test with clear layers: specs, fixtures, flows, page objects, clients,
shared configuration and reporting. MCP gives assistants a browser, and Playwright's agents plan,
write and heal tests with it, under review. Self-healing scores candidates, refuses when unsure,
suggests by default and never rewrites code.

## Revision

In a week, explain from memory the four steps of healing and the three modes.

## See also

- [Playwright 7: accessibility, visual, component and performance checks](07-quality-checks.md).
- Next: [Playwright 9: the interview](09-interview.md).
- [ADR 0003](../../../adr/0003-healing-never-rewrites-source.md) and [ADR 0004](../../../adr/0004-ai-optional-local-and-checked.md) on healing and AI; [Agentic AI for testers](../../15-agentic-ai-for-testers.md).
