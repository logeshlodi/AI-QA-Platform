# Self-healing and AI

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Playwright 8: architecture, MCP and healing](courses/playwright/08-architecture-mcp-healing.md)
- **Learning objectives:** by the end you can
  - explain how a healer scores candidates and when it must refuse;
  - choose a heal mode for a local run, a nightly run and a release;
  - say how a model is used here without being trusted.

This guide shows how a [locator](glossary.md#locator) can be repaired when the page changes, and why a healed test can
hide a real [bug](glossary.md#bug). The code is in `packages/self-healing-engine/`, `packages/ai-engine/` and
`packages/playwright-framework/src/healing/`. [ADRs](glossary.md#adr) 0003 and 0004 have the reasons.

## How healing works

1. While a locator works, the healer records a **fingerprint** of the element it found: test id, role,
   accessible name, text, attributes, its path in the tree.
2. When the locator later finds nothing, four rule strategies propose candidates from the page
   (by test id, role, text, attributes). Each candidate is **scored** against the fingerprint
   (`scoring.ts`: test id weighs most, 0.45; position in the tree least).
3. **One clear match** (above `HEAL_THRESHOLD`, 0.75 by default, and ahead of the runner-up by a margin)
   is a heal. Several close candidates are **ambiguous**: refused, unless a local model is enabled to
   break the tie. Nothing good enough is a **refusal**. Every outcome is recorded.

What happens next depends on `HEAL_MODE`:

| Mode      | Behaviour                                                                            |
| --------- | ------------------------------------------------------------------------------------ |
| `off`     | Plain [Playwright](glossary.md#playwright)                                           |
| `suggest` | The test still fails; the report says which locator would have worked (default)      |
| `runtime` | The healed locator is used for this run and logged; source files are never rewritten |

## Specs

| Spec                            | The point                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `healing/healer-local.spec.ts`  | Fingerprinting; runtime and suggest modes; refusing two identical buttons; refusing when the element is really gone; off mode |
| `healing/dynamic-id.spec.ts`    | Heals an id locator after the live page regenerates the id                                                                    |
| `healing/llm-tiebreak.spec.ts`  | A local model picks the right one of three identical buttons (`AI_ENABLED=true`)                                              |
| `ai/locator-generation.spec.ts` | A model suggests a locator from the aria snapshot, and declines instead of guessing                                           |

## The AI tasks

`packages/ai-engine/src/tasks/`: failure analysis, bug-report drafts, locator generation, element
picking, test data generation. Each one has a non-AI fallback, and each output is checked before use:

- **Failure analysis** classifies a failure as product, test, environment or [flaky](glossary.md#flaky-test). Rules decide first
  (free, instant, explainable); the model is asked only for what rules cannot classify.
- **Locator generation** may only pick from elements in the page's own accessibility tree, so it cannot
  invent a selector.
- **Generated data** must pass its [zod](glossary.md#zod) schema.

The provider is Ollama on the same machine, behind the `LlmProvider` [interface](glossary.md#interface); [AI](glossary.md#ai) is off unless
`AI_ENABLED=true`. Page text sent to a model is untrusted input: a page can contain words aimed at the
model.

## Agents and the MCP server

An agent is a model that may call tools in a loop until it answers. `packages/ai-agents` runs agents on the AI [SDK](glossary.md#sdk) ([ADR 0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md)). The guard rails sit outside the model: a budget of tool calls, approval before any tool that writes, and a schema on the answer. Tool errors go back to the model as data. Each run leaves one log line in `.aiqa/agents/runs.jsonl`.

The **Triage agent** says why a failed test failed. Rules decide first: passed on retry, a network error, many tests failing the same way, a stale locator. The model gets the rest, with two tools that read the test's history and the run's other failures. Its 34 labelled cases are in `src/triage/cases.ts`. Rules alone place 27, all correctly, and the other seven go to the model.

`packages/mcp-server` serves the platform's data as [MCP](glossary.md#mcp) tools: runs, failures, flaky tests, heal audit, triage and more. Claude Code, or any MCP client, can ask "why did last night's run fail?". The answer then comes from the run history, not from the model's memory.

## Ideas worth being able to explain

- **When not to heal.** A button that moved is a test-maintenance problem; a button that disappeared may
  be a product bug. Silent healing in a release gate turns the second into a green run.
- **Measure the model.** "It usually works" is not a test. The tie-break spec asserts which button it
  chose; the [unit tests](glossary.md#unit-test) run the tasks against a fake provider with known answers.
- **Playwright's own agents** (planner, generator, healer, set up in `.claude/agents`) heal test code
  while you write it. This engine heals at run time and leaves an audit trail. They solve different
  problems.

## Concept: scoring candidates and refusing to heal

### What it is

A healer compares the elements on the page with what it remembers of the lost one, and gives each
a score. It uses a candidate only when the score is high and clearly ahead of the next. Otherwise
it refuses.

### Why we need it

A wrong repair is worse than a failure. The test goes green while it clicks something else, so
nobody looks. A healer needs a clear rule for saying "I do not know".

### Simple explanation

While a locator works, the healer notes facts about the element: its test id, role, name, text and
place. When the locator finds nothing, it looks for elements with the same facts. One close match
is used or suggested. Two close matches, or none, mean the test fails as it should.

### Analogy

Meeting a friend at a station after years. Same voice, same height, same coat: you wave. Two
people who look alike: you wait and ask. Nobody alike: they are not here. The comparison stops at
stakes: a wrong wave is only embarrassing.

### Diagram

```mermaid
flowchart TD
  L[Locator finds nothing] --> S[Score every candidate]
  S --> Q{Best score at least 0.75?}
  Q -->|no| R[Refuse: the test fails]
  Q -->|yes| M{Clearly ahead of the next?}
  M -->|no| A[Ambiguous: refuse, or ask the model]
  M -->|yes| H[Suggest or use it, and record it]
```

### Real-world example

Suppose a "Delete account" button is renamed and a "Delete draft" button stands beside it. A
healer that takes the closest match without a margin could press the wrong one.

### Enterprise and production example

A release pipeline runs with healing off, so a missing button blocks the release. The nightly run
suggests repairs, and a person merges them in the morning as normal code changes.

### In this repository

- [`scoring.ts`](../../packages/self-healing-engine/src/scoring.ts) holds the weights; the test id counts
  most.
- [`healer-local.spec.ts`](../../packages/playwright-framework/tests/healing/healer-local.spec.ts) covers two identical buttons and an
  element that is really gone.
- `HEAL_MODE` chooses `off`, `suggest` or `runtime`; `suggest` is the default.

### When to use it and when not to

- Use it to suggest repairs after a planned change to the page.
- Use it where every heal is recorded and read by a person.
- Do not use it in a release gate; there a missing element must stop the run.

### Advantages and disadvantages

| Advantages                                | Disadvantages                |
| ----------------------------------------- | ---------------------------- |
| Renames cost minutes instead of hours     | A wrong heal can hide a bug  |
| Each decision has a score you can explain | Someone must read the record |

### Common mistakes

1. Lowering the threshold until everything heals. The refusals were the useful part.
2. Healing at run time and never fixing the source. The [page object](glossary.md#page-object) stays wrong.
3. Healing an [assertion](glossary.md#assertion). That changes what the test [promises](glossary.md#promise).

### Best practices

- Read the heal report as you read test failures.
- Test the refusals as carefully as the heals.
- Turn repeated heals into a page object change.

### Production recommendations

Keep healing off in release gates. Elsewhere record every heal, refusal and score, and alert when
the number of heals jumps.

### Told three ways

- **To a junior engineer:** the healer guesses only when it is very sure; otherwise the test
  fails.
- **To a senior engineer:** a threshold plus a margin turns "closest" into "clearly the same";
  refusal is a result, and mode depends on the pipeline.
- **In an interview:** "Our healer scores candidates against a stored fingerprint. It needs at
  least 0.75 and a clear lead, or it refuses. Healing is off in release gates, because a missing
  button may be a real bug, and suggestions are reviewed as code."

### Questions

- **Interview:** Why does the healer need a margin as well as a threshold?
  <details><summary>Answer</summary>Two elements can both score high. Without a margin it would choose between twins by chance.</details>
- **Coding:** Turn healing off for one spec file.
  <details><summary>Answer</summary>`test.use({ healMode: 'off' });`</details>
- **Scenario:** A healed test is green and users report a missing button. What happened?
  <details><summary>Answer</summary>The healer found a similar element. Check the heal record, then turn healing off where the button must exist.</details>

## Exercises

1. Say which mode fits a laptop, a nightly run and a release, and why.
2. Name one fact in the fingerprint that changes often and one that rarely does.
3. Find a refusal in the healing specs and explain it.

## Hands-on lab

Run the healing specs and look at the agents' log. The model commands need Ollama and are slow on
a laptop, so they are optional. A correct result: the specs pass, including the ones that check a
refusal.

```bash
npx pnpm test:ui tests/healing
npx pnpm test:unit                                    # the engines, with a fake model
npx cross-env AI_ENABLED=true pnpm test:ai            # the real local model (slow on a CPU)
npx pnpm aiqa agents triage --suite api               # triage the latest recorded run
npx cross-env AI_ENABLED=true pnpm agents:eval         # score Triage on its 34 cases with your model
npx pnpm aiqa agents log                              # what the agents did
npx pnpm mcp                                          # the MCP server on stdio (Claude Code starts it from .mcp.json)
```

## Mini project

Copy a small page to a local file and write a test for it. Change the page in four ways: rename a
button, move it, duplicate it and remove it. Predict each result in `suggest` mode, then check.

## Quiz

`pnpm aiqa quiz --topic ai` asks more questions on this subject. Three to start with:

1. What happens when two candidates score almost the same? <details><summary>Answer</summary>The healer refuses, unless a model may break the tie.</details>
2. What does `suggest` mode do to the test? <details><summary>Answer</summary>It still fails, and the report names the locator that would have worked.</details>
3. Who classifies a failure first, rules or the model? <details><summary>Answer</summary>Rules; the model gets only what they cannot decide.</details>

## Flashcards

| Front       | Back                                         |
| ----------- | -------------------------------------------- |
| Fingerprint | What the healer remembers about an element   |
| Threshold   | The lowest score that counts as a match      |
| Margin      | The lead the best match needs                |
| Refusal     | A deliberate "I do not know"; the test fails |

## Summary

A healer remembers, scores and either acts or refuses. Refusing is a feature. Suggest by default,
switch it off for releases, and review every repair. Models help only behind checks.

## Revision

In a week, draw the decision from "nothing found" to "healed" or "refused" from memory.

## See also

- [ADR 0004](../adr/0004-ai-optional-local-and-checked.md) on rules before models.
- [Test agents](11-test-agents.md), for turning heals into patches.
- Next: [Data and messaging](06-data-and-messaging.md).
