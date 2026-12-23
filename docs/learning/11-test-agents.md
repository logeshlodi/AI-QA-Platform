# 11. Test agents: Playwright's and ours

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Playwright 8: architecture, MCP and healing](courses/playwright/08-architecture-mcp-healing.md)
- **Learning objectives:** by the end you can
  - run [Playwright](glossary.md#playwright)'s planner, generator and healer in a coding assistant;
  - say how our own agents differ, and when to use which;
  - review a generated test and find an [assertion](glossary.md#assertion) that proves nothing.

Two sets of agents plan, write and repair tests in this [repository](glossary.md#repository). Playwright's run inside a coding
assistant while you work; ours run from the [command line](glossary.md#terminal) on the platform's own runtime. Both are
reviewed like any other change: nothing an agent writes is merged unread.

## Playwright's agents, in Claude Code

`npx playwright init-agents --loop=claude` put three agent definitions in
`packages/playwright-framework/.claude/agents` and the [MCP](glossary.md#mcp) server they drive in `.mcp.json`. Run them in
order, planner then generator then healer ([Playwright Test Agents](https://playwright.dev/docs/test-agents)).

1. **Open Claude Code in the framework.** `cd packages/playwright-framework` then `claude`. Approve the
   `playwright-test` MCP server when asked; it is `npx playwright run-test-mcp-server` from this repo.
2. **Plan.** Ask: _"Use the playwright-test-planner agent to plan tests for sorting and the cart on the
   SauceDemo inventory page."_ It runs `tests/seed.spec.ts` first (logged in through our [fixtures](glossary.md#fixture)),
   explores the page in a browser, and saves a Markdown plan in `specs/`. Read it; delete what you would
   not test.
3. **Generate.** Ask: _"Use the playwright-test-generator agent to generate tests for scenario 1 of
   specs/<plan>.md."_ It replays the steps in a real browser, checks each [locator](glossary.md#locator) and assertion live,
   and writes a spec under `tests/`.
4. **Heal.** Break a test on purpose (change one locator in a [page object](glossary.md#page-object)), run it, then ask: _"Use the
   playwright-test-healer agent to fix the failing test `<title>`."_ It replays the test, looks for the
   same element in the current page, patches the test and runs it again. If it decides the feature
   itself is broken, it skips the test rather than forcing it green.
5. **Review the diff** with `git diff`. Check every locator is a role, label or test id, every wait is a
   web-first assertion, and no assertion was weakened to make a test pass.

Running them uses your Claude plan. Nothing in this repository runs them for you.

## Our agents, from the command line

The same three jobs on the platform's runtime ([ADR 0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md)),
with the local model or a hosted one:

```bash
pnpm test:ui --project=auth                                 # once: saves the SauceDemo session
pnpm aiqa agents plan inventory --path /inventory.html --logged-in --focus "sorting and the cart"
pnpm aiqa agents generate specs/inventory.plan.md --scenario 1
pnpm aiqa agents heal-review                                # proposals only
pnpm aiqa agents heal-review --apply                        # asks before writing each patch
```

- **Planner**: reads the page's accessibility tree once and asks the model for 3 to 6 scenarios. The plan has the same Markdown layout as Playwright's, so either generator can use either plan.
- **Generator**: one model call per scenario, then the spec has to lint clean and pass three runs in a
  row with no retries. A failure goes back to the model once with the errors; a spec that still fails
  is moved out of `tests/` to `.aiqa/agents/rejected/` for you to read.
- **Healing review**: turns heal events from the self-healing engine into a one-line patch to a page
  object, with a pull-request description. It refuses when the old locator appears more than once,
  only in a spec, or on an assertion line.

## The other five agents

The same rules apply to the rest of the platform's agents. Plain code decides what it can, and the model does one job. Code checks the model's answer before anyone sees it.

| Agent                                  | The model's job                                                                     | What code checks                                                                      |
| -------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [Flaky](glossary.md#flaky-test) hunter | Names the likely cause from the errors                                              | Which tests are flaky (history), whether they still are (reruns)                      |
| [API](glossary.md#api) tester          | Proposes cases from the OpenAPI document, refusing only where it lists a 4xx answer | Operation exists, status documented, body valid exactly when success is expected      |
| Test data                              | Proposes edge-case records                                                          | Every record passes its schema; code builds any edge the model missed                 |
| Accessibility                          | Ranks axe findings by what users cannot do                                          | Every finding keeps axe's own level if the model skips it                             |
| Run reporter                           | Words the run summary                                                               | Every number must be in the run history, every failure named, or the template is used |

`pnpm agents:eval:all` runs every agent against its labelled cases with your model. The scores go into the run history as suite `agents`, so a model change that makes an agent worse shows up.

## How they differ

|                       | Playwright's agents                            | Ours                                                                                                       |
| --------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Where they run        | Inside a coding assistant, while you work      | `aiqa agents …`, in a terminal or [CI](glossary.md#ci)                                                     |
| How they see the page | Drive a live browser step by step through MCP  | One accessibility snapshot (planner); real test runs (generator)                                           |
| Model                 | The assistant's (a large hosted model)         | Local Ollama by default, or any OpenAI-compatible model                                                    |
| Healing               | Edits the failing test, reruns it, may skip it | Run-time healing records an event; the agent proposes a page-object patch and writes it only with your yes |
| What it may change    | Any file the assistant can edit                | `specs/`, `tests/generated/`, and approved one-line patches in `src/pages`, `src/components`, `src/flows`  |
| Proof it worked       | The generator checks steps live; you rerun     | Lint plus three passing runs, recorded in the agent log                                                    |
| Cost                  | Your assistant plan                            | Local [CPU](glossary.md#cpu) time, or your hosted model's tokens                                           |

Use Playwright's agents to explore and write tests quickly with a strong model beside you. Use ours
where the work must be repeatable and logged, or must run without a person at the keyboard.

## Ideas worth being able to explain

- **A healer can hide a [bug](glossary.md#bug).** If a button disappeared because the product broke, "healing" the locator
  turns a real failure green. Both healers guard against this differently: Playwright's may skip the
  test; ours never patches an assertion and asks a person before writing.
- **Generated tests need the same review as written ones.** Check locators, waits and that each
  assertion checks what the scenario says.
- **Small local models need more structure.** Our agents make one model call per job and let code do
  the checking; a large model can be trusted with a longer loop.

## Concept: reviewing a test that an agent wrote

### What it is

Reviewing a generated test means checking that it proves what the scenario says, and not only that
it is green. A person reads the locators, the waits and above all the assertions.

### Why we need it

An agent is rewarded for a passing test. The easiest passing test checks very little. It looks
finished, adds to the count, and will stay green on the day the feature breaks.

### Simple explanation

Read the scenario first, then the assertions, then the rest. Ask of each assertion: what bug would
turn this red?

```ts
// Weak: true on almost any page.
await expect(page).toHaveURL(/inventory/);
// Strong: the scenario said the badge shows the number of items.
await expect(inventoryPage.header.cartBadge).toHaveText('1');
```

### Analogy

A new colleague's expense report. The sums add up, and you still look at the receipts. The
comparison stops at intent: a colleague can tell you what they meant, and a model only produces a
likely answer.

### Diagram

```mermaid
flowchart TD
  S[Scenario] --> G[Generated test]
  G --> L{Lint and types clean?}
  L -->|no| B[Back to the agent, once]
  L -->|yes| R{Three green runs?}
  R -->|no| B
  R -->|yes| P{Would a real bug turn it red?}
  P -->|no| X[Rewrite the assertion]
  P -->|yes| M[Merge it as your own]
```

### Real-world example

A translated letter can be perfect in grammar and say the opposite of the original. Only someone
who knows what it should say will notice.

### Enterprise and production example

Teams that generate many tests track how many were changed in review, and why. They also break the
product on purpose in a test build, to see which generated tests notice.

### In this repository

- [`inventory.plan.md`](../../packages/playwright-framework/specs/inventory.plan.md) is a plan that an agent wrote and a
  person reviewed.
- [`agent.ts`](../../packages/ai-agents/src/generator/agent.ts) holds the generator, its rules and
  its two attempts.
- Specs that fail are kept in `.aiqa/agents/rejected/`, outside the test folders.

### When to use it and when not to

- Use it on every generated or healed test, before it is merged.
- Use it with a broken page: change the feature and see whether the test turns red.
- Do not use three green runs as a review; they prove the test is stable, not that it is
  useful.

### Advantages and disadvantages

| Advantages                                                | Disadvantages                                 |
| --------------------------------------------------------- | --------------------------------------------- |
| Keeps the speed of a generator with the trust of a person | Takes time from someone who knows the feature |
| Shows which prompts and examples need work                | Tiring when many tests arrive at once         |

### Common mistakes

1. Reading the test before the scenario. You then agree with what is there, and miss what is not.
2. Accepting a changed assertion from a healer. It may have adjusted the test to the bug.
3. Merging twenty tests in one review.

### Best practices

- Break the feature once and run the new test.
- Keep generated tests in small [pull requests](glossary.md#pr).
- Send repeated review remarks back into the rules or examples of the agent.

### Production recommendations

Mark generated tests in the pull request and require a named reviewer. Never let an agent merge
its own work.

### Told three ways

- **To a junior engineer:** ask what bug would make this test fail; if you cannot say, the test is
  not ready.
- **To a senior engineer:** stability checks are automatic, but assertion strength needs a person
  or a mutation; review intent first.
- **In an interview:** "Lint and three green runs show that a generated test is stable, not that
  it is useful. I read the scenario first and ask what bug would turn each assertion red. Often I
  break the feature once to see whether the test notices."

### Questions

- **Interview:** A generated test passes ten times. Why might it still be worthless?
  <details><summary>Answer</summary>Its assertions may be true on any page. It must fail when the feature is broken.</details>
- **Coding:** Improve `await expect(page.getByRole('main')).toBeVisible()` for "the cart shows two items".
  <details><summary>Answer</summary>`await expect(cartPage.items).toHaveCount(2)`, and check both names.</details>
- **Scenario:** The healer made a test green by changing an expected price. What do you do?
  <details><summary>Answer</summary>Undo it. A changed price is a product question; find out which price is right.</details>

## Exercises

1. Explain why our healer never changes an assertion.
2. Choose Playwright's agents or ours for: a new page today; a nightly job with no person present.
3. Find an assertion in a spec that would survive a broken feature.

## Hands-on lab

Run the spec that turns a healed locator into a patch, then read the agents' log. A correct
result: the spec passes, and the log names each agent with its time.

```bash
pnpm test:ui tests/healing/heal-review.spec.ts   # a healed locator becomes a patch that works
pnpm aiqa agents log                             # what every agent did
pnpm aiqa quiz --topic ai
```

## Mini project

Generate one test with either set of agents. Review it with the questions above, and write down
each change. Then break the page on purpose and check that your version turns red.

## Quiz

`pnpm aiqa quiz --topic ai` asks more questions on this subject. Three to start with:

1. Where does a failed generated spec go? <details><summary>Answer</summary>To `.aiqa/agents/rejected/`, outside the test folders.</details>
2. What do three green runs prove? <details><summary>Answer</summary>That the test is stable.</details>
3. Who decides whether a heal is written? <details><summary>Answer</summary>A person.</details>

## Flashcards

| Front          | Back                                            |
| -------------- | ----------------------------------------------- |
| Planner        | Reads a page and lists scenarios                |
| Generator      | Writes a spec for one scenario and checks it    |
| Healer         | Proposes a repair for a lost locator            |
| Weak assertion | One that stays green when the feature is broken |

## Summary

Agents plan, write and repair tests. Code checks that the result is clean and stable. You check
that it would notice a real bug.

## Revision

In a week, review one old test as if an agent had written it. Which of its assertions would notice
a bug?

## See also

- [Self-healing and AI](05-self-healing-and-ai.md).
- [Agentic AI for testers](15-agentic-ai-for-testers.md), on testing the agents themselves.
- Next: [Testing a web app you own](12-web-and-component-testing.md).
