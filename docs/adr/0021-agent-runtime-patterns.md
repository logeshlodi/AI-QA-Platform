# 0021. Agent runtime patterns: workflows, checkpoints, a supervisor and a critic on our own runtime

Date: 2026-12-16. Status: accepted, as built in Phase 11, Sprints A0 to A4, and kept after the
Sprint A6 comparison with LangGraph.js on one workflow (see [the comparison](#comparison-with-langgraphjs-sprint-a6)).

## Context

[ADR 0014](0014-agents-rules-first-on-the-ai-sdk.md) built one-job agents on the AI SDK and said to
revisit a framework such as LangGraph "if an agent ever needs branching state or long-lived memory".
Phase 11 needs exactly that kind of work ([agentic-plan.md](../agentic-plan.md)): a story or a test
case taken through nine agents to a release note, runs that last an hour on a CPU model and must
survive a crash, a person asked before the risky steps, and evals that score the whole task. The
platform has to stay testable without a model, keep AI optional (ADR 0004) and keep people in charge
of writes.

## Decision

The patterns are built as small modules on the existing runtime (`packages/ai-agents/src`), each with
a rules-only path and unit tests on scripted models:

- **Guardrails** (`guardrails/`): personal data masked before a prompt reaches a hosted model,
  injection patterns in tool results flagged (or refused in `block` mode), a token budget per run, and
  a typed refusal (`AgentRefusal`) that callers handle as a result.
- **Versioned prompts** (`prompt-library.ts`, `prompt-versions.ts`): every run record names the
  prompt it sent (`triage@1`); a test fails when a prompt's text changes and its version does not.
- **Hand-off contracts** (`handoffs.ts`): a zod schema for what each step passes the next, checked on
  both sides of every hand-off.
- **Workflow runs** (`workflow/`): a plan of typed steps run one at a time, a checkpoint after every
  step (`.aiqa/runs/<id>/state.json`, written beside and renamed over), `--resume`, at most two
  re-plans and 20 steps, and approval per risky step with what the run has found so far.
- **Supervisor** (`supervisor.ts`): sub-agents behind hand-off contracts, inside one shared budget of
  hand-offs and tokens.
- **Reflection** (`reflect.ts`): the judge scores an answer against its rubric, and a weak answer gets
  one retry with the critic's reasons; the better of the two is kept.
- **Tracing** (`tracing.ts`): a span per run, step and tool call with the Gen AI conventions
  (`gen_ai.*`), always to `.aiqa/agents/spans.jsonl` and to an OTLP endpoint when one is set.
- **Decisions by rules, words by the model**: the release gates (`orchestrate/gates.ts`) decide go or
  no-go; a model may only word the note.
- **Whole-task evals** (`evals/tasks.ts`): success, tool-call accuracy, steps, tokens and minutes per
  task, recorded nightly and charted in the web app.

## Alternatives considered

- **LangGraph.js** (MIT): a graph of nodes with shared state, checkpointers and human-in-the-loop
  interrupts, which covers most of the list above. Not adopted for the build: the runtime already had
  the budget, approval, schema and run log that ADR 0014 requires, and a graph library would sit
  beside it rather than replace it, with its own state model to learn and test. Sprint A6 ran the
  same failure-to-bug workflow on both and scored them with the same whole-task eval; the result is
  below.
- **A hosted agent platform**: ruled out by the plan's open-source and local-model rules.
- **One long prompt with every step in it**: cannot be checkpointed, resumed, approved per step or
  scored per step, and a small local model loses track of a long plan.

## Consequences

- Each pattern is a few hundred lines that a tester can read, and every one is unit-tested on
  scripted models, so CI needs no model and no network.
- A run can be stopped, resumed, followed step by step and audited from files in `.aiqa/`.
- The repository owns this code: a feature LangGraph.js gains (a new checkpointer, a visual studio)
  does not arrive for free. The A6 comparison found that cost still worth paying; the reasons to
  look again are listed under the comparison.
- Learning guide [15](../learning/15-agentic-ai-for-testers.md) teaches the patterns, and the
  `agents` quiz topic asks about them.

## Comparison with LangGraph.js (Sprint A6)

**The question:** does a graph library run the platform's most common workflow better than our own
runtime? The workflow is a failed test in, Triage's verdict, and a bug report when (and only when)
the failure is the product's.

**How it was compared.** `packages/langgraph-compare` builds that workflow as a LangGraph.js
`StateGraph` (`@langchain/langgraph` 1.8.1 and `@langchain/core` 1.5.5, both MIT). It has four nodes:

- `start` guards the prompt.
- `think` is one model round.
- `tools` is one tool round.
- `bug` is the bug report, reached only on a product verdict.

The checkpointer saves the state after each node. Everything the model sees is shared with our
version: the Triage prompt, the two read-only tools, the answer schema, the tool budget of two, the
guardrails and the bug agent. Only the loop around the model differs. Both runtimes run the twelve
tasks of `evals/tasks.ts` and are scored by the same `scoreTask`.

`pnpm agents:compare` runs both on a scripted "oracle" model that gives the right answers, so any
difference comes from the runtime itself. `pnpm agents:compare --model` runs both on the model in
`.env`, on the laptop. The package's tests check that both runtimes behave the same in three cases:
the budget stop, the fallback when the model fails, and a resume after a crash.

**Results** (oracle model, 16 Dec 2026, in the build container):

| Runtime      | Ended right | Tool-call accuracy | Steps per task | Tokens per task | Time per task |
| ------------ | ----------- | ------------------ | -------------- | --------------- | ------------- |
| Our runtime  | 12 of 12    | 100%               | 2.5            | 38              | about 5.5 ms  |
| LangGraph.js | 12 of 12    | 100%               | 2.5            | 38              | about 11 ms   |

Both runtimes ended every task the same way: the same verdicts, tool calls, steps and tokens. The
oracle model answers at once, so the time column is the runtime's own cost. LangGraph.js adds about
6 ms per task, which is too small to matter next to a local model's minute per task. The run with
the laptop's model has not been recorded yet.

**What else the comparison showed:**

- **Dependencies.** LangGraph.js brings 17 packages and about 58 MB to `node_modules`. They include
  `js-tiktoken` (21 MB of tokenizer tables) and `langsmith`, a client for LangChain's hosted tracing
  service. The client stays off unless `LANGSMITH_TRACING` is set, but it is one more way for run
  data to leave the machine. Our runtime adds nothing beyond `ai` and `zod`, which the platform
  already uses.
- **Two model clients.** LangGraph's ready-made agent (`createReactAgent`) expects a LangChain chat
  model, and it has moved to the separate `langchain` package. The platform's models are AI SDK
  models, chosen in one place (`model.ts`). So the comparison calls the AI SDK model from inside the
  nodes. That meant writing the tool loop, the budget, the guardrail calls and the run-log line again
  as nodes: `graph.ts` is about 300 lines, against 140 for `runtime.ts`.
- **What LangGraph gives for free.** Resume after a crash comes from its checkpointer: a test crashes
  the bug node and carries on without asking Triage again. The graph can also draw itself as a
  diagram. Both are useful, but the platform already has resume (`workflow/`, with
  `.aiqa/runs/<id>/state.json`) and a step-by-step view of each run (the run log, spans and the web
  app's workflow page). LangGraph's built-in `MemorySaver` keeps state only in memory; a checkpoint
  that survives a restart needs another package, such as a SQLite or Postgres checkpointer.

**The winner: our runtime, for this repository.** The scores are the same, so the runtime does not
change the outcome. LangGraph.js would add a second model client, 17 packages and a hosted-tracing
client, to give two things the platform already has. Keeping one small runtime also keeps the code a
beginner reads to a few hundred lines with no framework to learn first.

**When to look again:**

- A workflow needs parallel branches, sub-graphs or routes decided while it runs, beyond the fixed
  plans of `workflow/` and `orchestrate/`.
- Durable checkpoints, interrupts or a visual debugger would cost more to keep up here than to adopt.
- `pnpm agents:compare --model` on the laptop shows the two runtimes ending tasks differently.

`packages/langgraph-compare` stays as the worked example. Nothing else in the repository may depend on
it or on LangGraph.js.
