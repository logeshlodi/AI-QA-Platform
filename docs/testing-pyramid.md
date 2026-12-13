# The platform's own testing pyramid

The platform tests other people's software, so its own tests have to be the kind it recommends.
This page is about the tests of the platform itself: the engines, the agents, the CLI and the
scripts. The [test strategy](test-strategy.md) covers the suites the platform runs against the demo
applications.

```mermaid
flowchart TB
  E2E["Self-tests: the platform's own suites run in CI (UI, API, data, mobile)"]
  INT["Integration: adapters over real HTTP, SQLite stores on disk, the CLI as a process"]
  CON["Contracts: a zod schema per agent answer, JSON Schema export"]
  SNAP["Snapshots: every system prompt and every project template, as files"]
  UNIT["Unit: Vitest, 48% line coverage gate, Stryker mutation 80% break"]
  E2E --- INT --- CON --- SNAP --- UNIT
```

| Layer       | Where                                                                                                   | What it proves                                                                                                       | Runs                             |
| ----------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Unit        | `packages/*/tests`, `scripts/tests`                                                                     | each decision in isolation: scoring, selection, triage rules, report text                                            | every push, `pnpm test:unit`     |
| Coverage    | `vitest.config.ts`                                                                                      | the floor never drops: statements 48, branches 46, functions 51, lines 48                                            | every push, `pnpm test:coverage` |
| Mutation    | `stryker.config.mjs`                                                                                    | the tests notice small changes in the self-healing engine: 87% killed, the build breaks below 80                     | weekly, `pnpm test:mutation`     |
| Snapshot    | `packages/ai-agents/tests/prompts.snapshot.test.ts`, `packages/templates/tests/render.snapshot.test.ts` | a prompt or a generated project changes only on purpose; the diff shows in review                                    | every push                       |
| Contract    | `packages/ai-agents/tests/contracts.test.ts`                                                            | every agent's answer has a zod schema, a good answer passes, a bad one is refused, and every model caller is covered | every push                       |
| Hand-off    | `packages/ai-agents/tests/handoffs.test.ts`                                                             | what one agent passes the next (story, conditions, plan, spec, failure, next step, gates) has a zod schema           | every push                       |
| Integration | `packages/ai-agents/tests/adapters.integration.test.ts`, the SQLite store tests                         | the model adapters speak the Ollama and OpenAI-compatible protocols over a real socket; the stores work on disk      | every push                       |
| Self-tests  | the CI workflows                                                                                        | the whole platform, end to end, against live demo sites and the Docker stack                                         | every push and nightly           |

## Snapshots

A snapshot is a file under `__snapshots__/` that holds the exact text a prompt or a template
produces. When the text changes, the test fails and shows the difference. If the change is
intended, update the files and commit them with the change:

```bash
pnpm vitest run -u packages/ai-agents/tests/prompts.snapshot.test.ts
```

In CI (`CI=true`) Vitest never writes a missing snapshot; it fails instead, so a snapshot cannot
appear without someone committing it.

A changed system prompt also needs a new version. Bump its number in
`packages/ai-agents/src/prompt-versions.ts`, then run the unit tests locally: the prompt-library
test adds the new version's hash to `__snapshots__/prompts/versions.lock.json` and never changes an
old one. A text changed with the same version fails the test, so every `prompt: triage@2` in the
run log means one exact text. In CI the lock is never written, like a snapshot.

## Contracts

`AGENT_OUTPUT_CONTRACTS` in `packages/ai-agents/src/contracts.ts` lists one zod schema per agent.
The contract test checks three things for each: a valid answer parses, an invalid one is refused,
and the schema converts to JSON Schema (what the model is given as structured output). A last test
reads the source and fails if an agent calls the model without a contract in the list.

## Hand-offs

`HANDOFF_CONTRACTS` in `packages/ai-agents/src/handoffs.ts` checks what one agent hands the next in a
run from a story to a release note: story to conditions, conditions to plan, plan to spec, a failed
run to Triage, Triage to its next step, and every gate's result to the release note. Where a model's
contract checks one answer, a hand-off also checks that the parts agree: a gap names a condition of
the same story, coverage points at a scenario that is in the plan, and a product failure can only go
to a bug report, never to healing. `checkHandoff(name, value)` returns the value typed, or throws
with every problem on its own line.

## Integration

The adapter test starts a small HTTP server on a random local port that answers like Ollama
(`/api/tags`, `/api/generate`, `/api/chat`) and like an OpenAI-compatible server
(`/v1/chat/completions`). The real providers then talk to it: the request on the wire, the
structured-output parsing, the contract check and the run log are all exercised, with no mocks in
between. Nothing leaves the machine.

## What is not tested here

Model quality. That is measured by the labelled evals and the judge model (`aiqa agents eval`),
nightly, because it needs a real model and takes an hour.
