# 0021. Agent runtime patterns: workflows, checkpoints, a supervisor and a critic on our own runtime

Date: 2026-12-16. Status: accepted, as built in Phase 11, Sprints A0 to A4. The LangGraph.js
comparison planned for Sprint A6 tests this decision on one workflow; its result will be added here.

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
  beside it rather than replace it, with its own state model to learn and test. Sprint A6 runs the
  same failure-to-bug workflow on both and scores them with the same whole-task eval; this ADR
  records the result.
- **A hosted agent platform**: ruled out by the plan's open-source and local-model rules.
- **One long prompt with every step in it**: cannot be checkpointed, resumed, approved per step or
  scored per step, and a small local model loses track of a long plan.

## Consequences

- Each pattern is a few hundred lines that a tester can read, and every one is unit-tested on
  scripted models, so CI needs no model and no network.
- A run can be stopped, resumed, followed step by step and audited from files in `.aiqa/`.
- The repository owns this code: a feature LangGraph.js gains (a new checkpointer, a visual studio)
  does not arrive for free. The A6 comparison is the check that this cost is still worth paying.
- Learning guide [15](../learning/15-agentic-ai-for-testers.md) teaches the patterns, and the
  `agents` quiz topic asks about them.
