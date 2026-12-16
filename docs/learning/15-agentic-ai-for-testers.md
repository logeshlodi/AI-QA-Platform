# Agentic AI for testers: testing software that decides its own next step

An agent is a model in a loop: it reads a task, chooses a tool, reads what the tool returned, and
chooses again until it answers. That makes it useful for work with no fixed script (why did this test
fail, what should this story's tests be) and hard to test, because the path changes from run to run.
This repository runs fifteen agents on one small runtime
([ADR 0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md),
[ADR 0021](../adr/0021-agent-runtime-patterns.md),
[architecture](../architecture/ai-and-healing.md)), and Phase 11 joins them into runs that go from a
story or a test case to a release note. This guide is about testing that kind of system. Four ideas
carry it.

## 1. Put the limits outside the model, where a test can check them

A model can be asked to stay within a budget, ask before writing and answer in a set shape. It can
also forget. So every limit that matters lives in code around the model, in `runAgent`
(`packages/ai-agents/src/runtime.ts`), and each one is a plain unit test:

- **A tool-call budget** (6 by default). Past it the tool is withdrawn and the model must answer.
- **Approval for every tool that writes.** With nobody to ask, the answer is no.
- **A schema on the answer** (zod). A malformed answer falls back to the rules' verdict or to
  `unknown`, never to a guess.
- **Guardrails** (`src/guardrails/`): personal data masked before a prompt reaches a hosted model
  (a local model keeps it, since nothing leaves the machine), known injection patterns in tool
  results flagged and passed on as quoted data, a token budget per run, and a typed
  refusal (`AgentRefusal`) that every caller handles instead of an exception.

The tests drive the runtime with scripted models (`packages/ai-agents/tests/mock.ts`): each turn of
the model is written out, so a test can make the model loop, overrun or answer badly on purpose and
check what the runtime does. `tests/guardrails.test.ts` plants a card number and an "ignore your
instructions" line and checks that, for a hosted model, the card is masked and the model is warned
about the line.

Rules still answer first wherever one clear signal decides (ADR 0004), so every agent works with AI
switched off and CI never calls a model.

## 2. Check every hand-off, not only the last answer

In a run of nine agents, a wrong field at step two surfaces as a strange result at step seven. The
fix is the same as for services: a contract at every boundary. `src/handoffs.ts` holds a zod schema
for what each step passes the next (story to conditions, conditions to plan, plan to spec, run to
triage, triage to a bug or a heal, gates to the release note), and `tests/handoffs.test.ts` keeps a
valid and an invalid example of each. The supervisor (`src/supervisor.ts`) checks both sides of every
sub-agent call, so a sub-agent that drifts is refused where it drifted.

Where a decision matters, rules make it and the model only words it. The release gates
(`src/orchestrate/gates.ts`) say pass, fail or open from what the steps found; the release agent
writes the note around them, so a fluent model cannot talk a failed gate into a go.

## 3. A long run must survive a crash and explain itself afterwards

An orchestrated run (`pnpm aiqa orchestrate --story <file>`) can take an hour with a local model, and
a test of it has to be able to stop it half-way. The workflow engine (`src/workflow/`) runs a plan of
typed steps one at a time and writes a checkpoint after each (`.aiqa/runs/<id>/state.json`), so
`--resume <id>` carries on from the first unfinished step. That is the A1 gate as a unit test: a
three-step run stopped after step two resumes and ends with the same results as one that never
stopped (`tests/workflow.test.ts`).

To find out afterwards why a run went the way it did, there are three records:

- **The run log** (`.aiqa/agents/runs.jsonl`): every agent call with its input, tool calls, answer,
  prompt version (`triage@1`), model, steps, tokens and time.
- **The step log** (`.aiqa/runs/<id>/steps.jsonl`) and each step's evidence beside it.
- **A trace** with a span per step and per tool call, by OpenTelemetry's Gen AI conventions
  (`src/tracing.ts`), in `.aiqa/agents/spans.jsonl` and in Tempo when the stack is up.

A risky step (writing specs, starting browsers) waits for a person, who sees the step, why the plan
wants it and what the run has found so far.

## 4. Score the whole task, and what it cost

An agent's answer can be right while the job fails, or the job can succeed at five times the cost.
So the evals here work at three levels:

- **One answer, exactly:** labelled cases per agent (30 failures for Triage), run on rules and
  scripted models in CI and on the real model on the laptop, each with a gate.
- **One answer, judged:** a second model scores prose against a rubric (`src/judge.ts`). A judge that
  likes everything measures nothing, so each rubric has a good and a poor sample, and the scores
  count only when the judge tells them apart.
- **The whole task:** `aiqa agents eval tasks` takes twelve labelled failures through Triage and, for
  a product failure, the bug agent, and scores each on whether it ended right, tool-call accuracy
  (calls that ran cleanly and did not repeat), model steps, tokens and minutes
  (`src/evals/tasks.ts`). The nightly records them and the web app's agents page charts them, so a
  new prompt or model that gets cheaper but worse shows up as two lines moving apart.

Reflection (`src/reflect.ts`) is the same idea at run time: a critic scores the answer, and a weak one
gets one more try with the critic's reasons. One, because on a small local model a second loop tends
to trade one gap for another.

## What else to test in an agentic feature

| Risk                                    | Test                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| The model loops or calls a tool forever | A scripted model that keeps calling: the budget stops it with a clear reason (`runtime.test.ts`) |
| A tool result carries instructions      | Plant one in a tool result: it is flagged and stays quoted (`guardrails.test.ts`)                |
| A prompt changes by accident            | Prompt snapshots, and a version that must move with the text (`prompt-library.test.ts`)          |
| An agent learns from its own answers    | Only people's decisions are stored (`memory.ts`); an agent's own answers never are               |
| A write happens without a person        | Every writing tool denied by default; approval tested both ways                                  |
| The agent is right but too slow         | Minutes and tokens per task in the nightly, charted, so a regression is visible                  |
| A run cannot be followed afterwards     | Every step logged and traced; a resumed run's log shows only the steps it ran again              |
