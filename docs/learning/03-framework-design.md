# Framework design

Chapter-template: v1

## About this chapter

- **Read time:** 30 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Framework 1](courses/framework/01-design-start-up-fixtures.md) and
  [Playwright features](02-playwright-features.md)
- **Learning objectives:** by the end you can
  - say what each folder of the framework holds, and why;
  - explain how a test can depend on another without anyone noticing;
  - prove that a suite is isolated, and find the test that is not.

This guide shows how the framework is put together, and how to add to it without making it worse.
The code is in `packages/playwright-framework/src/`. The reasons are in [`docs/adr`](../adr); start
with 0002 and 0003.

## The pieces

| Folder                  | What it holds                                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/fixtures/index.ts` | The dependency-injection container: [fixture](glossary.md#fixture) sets merged with `mergeTests` into the one `test` every spec imports                        |
| `src/pages/saucedemo/`  | [Page objects](glossary.md#page-object): [locators](glossary.md#locator) defined once, actions, no [assertions](glossary.md#assertion) about business outcomes |
| `src/components/`       | Parts several pages share: the header, a product card                                                                                                          |
| `src/flows/`            | Facades over several pages: a spec says what it buys, `CheckoutFlow` knows how                                                                                 |
| `src/checks/`           | Accessibility, console errors, security headers, Lighthouse                                                                                                    |
| `src/healing/`          | The [Playwright](glossary.md#playwright) side of self-healing (guide 05)                                                                                       |
| `src/perf/`             | Web Vitals, resource timing, throttling, memory, tracing (guide 07)                                                                                            |
| `tests/setup/`          | `health.setup.ts` pings every demo target; `auth.setup.ts` saves a login                                                                                       |

## Fixtures are the container

Read `src/fixtures/index.ts` from top to bottom; it is short. Things to notice:

- **Scope.** `env` and `targetStatus` are worker fixtures, made once per worker. Pages and flows are
  test fixtures, made fresh for every test. A shared page or browser between tests would break
  parallel runs, which is why no singleton holds one ([ADR](glossary.md#adr) 0002).
- **Auto fixtures.** `targetGuard` runs for every test without being asked for: when a spec's demo site
  failed its health check, the test is skipped with a `target-down` annotation instead of failing. "The
  site was down" and "the test failed" are different results.
- **Options.** `test.use({ healMode: 'off' })` changes one spec's behaviour without touching the others.
- **Composition.** Fixtures depend on fixtures: `checkoutFlow` asks for three page objects, and
  Playwright builds them in order and tears them down after.

## Page objects, components and flows

`InventoryPage.card(name)` filters the product cards by name and returns a `ProductCard` that works only
inside that card: one locator scoped by content, not `nth(3)`. Locators carry `describe()`, so [traces](glossary.md#trace)
read "Sort dropdown", not a selector. A page object exposes actions and locators; the spec makes the
assertions, so a page object never hides a failure.

## Configuration

`packages/shared/src/env.ts` parses every environment variable once with [zod](glossary.md#zod). A typo in a variable name
fails at start-up with a clear message, before a browser opens. `.env.example` lists them all.

## Boundaries that keep it maintainable

ESLint enforces two import rules (`eslint.config.mjs`): `shared` never imports Playwright, and the
engines never import the [test runner](glossary.md#runner). So the self-healing, [AI](glossary.md#ai), reporting and test-data engines are plain
[TypeScript](glossary.md#typescript), unit-tested in milliseconds, and usable from the [CLI](glossary.md#cli). When you add code, put it in the
lowest layer that can hold it.

## Isolation

Every test must pass alone, in any order, in any worker. `pnpm test:shuffle` proves it for the whole
suite. A module-level variable shared by two tests is the classic way to break it (lab 05). Each worker loads the file separately, so the second test may never see what the first one set.

## Adding a page object, the quick way

```bash
npx pnpm aiqa new page Inventory --path /inventory.html --url
```

It opens the live page, builds `getByRole` locators for the unique named elements in its accessibility
tree, and writes a page object and a starter spec. Read what it wrote before keeping it.

## Concept: test isolation and random order

### What it is

An isolated test gives the same result alone, in any order and beside any other test. Running the
suite in a random order is the cheapest way to prove it.

### Why we need it

Tests that lean on each other fail in groups and pass when you look at them one by one. They also
block parallel runs, because two workers cannot keep the order that one worker had.

### Simple explanation

A test may use only what it made or what a fixture gave it. This breaks the rule:

```ts
let orderId: string; // shared by two tests

test('creates an order', async () => {
  orderId = await create();
});
test('cancels the order', async () => {
  await cancel(orderId); // undefined when it runs alone
});
```

The fix is a fixture that creates an order for each test that needs one.

### Analogy

A shared kitchen. If you count on the clean pan someone left yesterday, dinner fails the day they
are away. Bring your own pan. The comparison stops at cost: a pan is cheap, and a full set of test
data may not be.

### Diagram

```mermaid
flowchart LR
  subgraph Leaning
    A[Test A makes data] --> B[Test B uses it]
  end
  subgraph Isolated
    F1[Fixture makes data] --> C[Test A]
    F2[Fixture makes data] --> D[Test B]
  end
```

### Real-world example

Imagine a suite that is green for a year. A new test is added at the top of a file, and eleven
others turn red. None of them is wrong alone; each had relied on what the one before it left
behind.

### Enterprise and production example

With hundreds of tests across many workers, isolation decides whether the suite can be split at
all. Teams run a shuffled build every night. The seed in its log lets anyone replay the failing
order.

### In this repository

- `pnpm test:shuffle` runs the [UI](glossary.md#ui) suite in a random order and prints the seed.
- [`locks-and-shuffle.spec.ts`](../../packages/playwright-framework/tests/features/locks-and-shuffle.spec.ts) shows a lock for the rare resource
  that really is shared.
- [`index.ts`](../../packages/playwright-framework/src/fixtures/index.ts) gives every test its own pages and
  flows.
- [Lab 05](../../packages/examples/labs/05-shared-state) has the broken version to repair.

### When to use it and when not to

- Use it for every test; it is the default, not an option.
- Use it with a named lock when two tests must share one real thing.
- Do not use it to justify a full reinstall of the system for each test; own your records instead.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                  |
| --------------------------------------------- | ---------------------------------------------- |
| Any test can run alone, so debugging is quick | Each test pays for its own set-up              |
| The suite can be split across machines        | A shuffled run finds problems someone must fix |

### Common mistakes

1. A module variable that carries a value between tests. Each worker loads its own copy.
2. Serial mode to keep a fragile order alive. It hides the dependency and stops parallel runs.
3. Cleaning up at the end of the test body. A failure skips it; clean up in the fixture.

### Best practices

- Create what you need, with a unique name, inside a fixture.
- Shuffle in a nightly build and keep the seed in the log.
- When a test fails only in a group, run it alone first.

### Production recommendations

Run a shuffled build on a schedule and treat its failures as [bugs](glossary.md#bug). Forbid serial mode by rule, and
offer locks for the few real cases.

### Told three ways

- **To a junior engineer:** your test must work when it is the only one that runs.
- **To a senior engineer:** isolation is what makes parallel runs and sharding safe; fixtures own
  set-up and clean-up, and a random order with a seed proves it.
- **In an interview:** "Every test creates its own data through fixtures and cleans up there. I
  prove it by running the suite in a random order with a printed seed. In this [repository](glossary.md#repository) that is
  test:shuffle, and the few shared resources use a named lock instead of serial mode."

### Questions

- **Interview:** How do you find out that two tests depend on each other?
  <details><summary>Answer</summary>Run them alone and in a random order. The one that fails alone was using something the other left.</details>
- **Coding:** Replace a shared `orderId` variable.
  <details><summary>Answer</summary>Write a fixture that creates the order, passes its id to the test with `use`, and deletes it afterwards.</details>
- **Scenario:** A test passes alone and fails in the full run. Name two causes.
  <details><summary>Answer</summary>Another test changes the same record, or an earlier test leaves state behind. Replay the run with its seed to see which.</details>

## Exercises

1. Draw the folders of `src/` and an arrow for each allowed import.
2. Find a worker fixture and a test fixture, and say why each has that scope.
3. Say which layer a new date helper belongs in, and why.

## Hands-on lab

Make a page object with the [command line](glossary.md#terminal) tool and read what it wrote. A correct result: every
locator uses a role and a name, and the starter spec passes.

## Mini project

Write a fixture that gives a test a signed-in user with two items in the cart. Use it in three
tests. Then run them shuffled ten times with different seeds.

## Quiz

`pnpm aiqa quiz --topic framework` asks more questions on this subject. Three to start with:

1. What does the target guard do when a demo site is down? <details><summary>Answer</summary>It skips the test and says so, instead of failing it.</details>
2. Who makes the assertions, the page object or the spec? <details><summary>Answer</summary>The spec.</details>
3. How do you replay a shuffled failure? <details><summary>Answer</summary>Run again with the printed seed.</details>

## Flashcards

| Front          | Back                                           |
| -------------- | ---------------------------------------------- |
| Isolation      | Same result alone, in any order, in any worker |
| Worker fixture | Made once for each worker                      |
| Test fixture   | Made fresh for each test                       |
| Seed           | The number that repeats a random order         |

## Summary

Fixtures build what a test needs and clean it up. Page objects hold locators and actions; specs
hold assertions. Every test passes alone, and a random order proves it.

## Revision

In a week, answer from memory: why is a module variable shared by two tests a bug even when the
suite is green?

## See also

- [Framework 2: reporting, the AI layer and the run](courses/framework/02-reporting-ai-and-the-run.md).
- [ADR folder](../adr), with the reasons for the design.
- Next: [API testing](04-api-testing.md).
