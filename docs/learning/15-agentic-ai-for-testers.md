# Agentic AI for testers: testing software that decides its own next step

Chapter-template: v1

## About this chapter

- **Read time:** 55 minutes
- **Difficulty:** Advanced
- **Prerequisites:** [AI 2: RAG, vector stores and agents](courses/ai/02-rag-vector-stores-agents.md) and
  [Testing AI features](13-testing-ai-features.md)
- **Learning objectives:** by the end you can
  - test the limits around an agent with a scripted model;
  - put a contract at each hand-off of a long run;
  - score a whole job, with its cost, and not only one answer.

An agent is a model in a loop: it reads a task, chooses a tool, reads what the tool returned, and
chooses again until it answers. That makes it useful for work with no fixed script, such as asking why a test failed. It also makes it hard to test, because the path changes from run to run.
This [repository](glossary.md#repository) runs fifteen agents on one small runtime
([ADR 0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md),
[ADR 0021](../adr/0021-agent-runtime-patterns.md),
[architecture](../architecture/ai-and-healing.md)). It joins them into runs that go from a story or a [test case](glossary.md#test-case) to a release note. This guide is about testing that kind of system. Four ideas
carry it.

## 1. Put the limits outside the model, where a test can check them

A model can be asked to stay within a budget, ask before writing and answer in a set shape. It can
also forget. So every limit that matters lives in code around the model, in `runAgent`
(`packages/ai-agents/src/runtime.ts`), and each one is a plain [unit test](glossary.md#unit-test):

- **A tool-call budget** (6 by default). Past it the tool is withdrawn and the model must answer.
- **Approval for every tool that writes.** With nobody to ask, the answer is no.
- **A schema on the answer** ([zod](glossary.md#zod)). A malformed answer falls back to the rules' verdict or to
  `unknown`, never to a guess.
- **Guardrails** (`src/guardrails/`): personal data is masked before a prompt reaches a hosted model. A local model keeps it, since nothing leaves the machine. Known injection patterns in tool results are flagged and passed on as quoted data. Each run has a token budget, and callers get a typed refusal (`AgentRefusal`) instead of an exception.

The tests drive the runtime with scripted models (`packages/ai-agents/tests/mock.ts`). Each turn of the model is written out. A test can make the model loop, overrun or answer badly on purpose, and check what the runtime does. `tests/guardrails.test.ts` plants a card number and an "ignore your
instructions" line and checks that, for a hosted model, the card is masked and the model is warned
about the line.

Rules still answer first wherever one clear signal decides ([ADR](glossary.md#adr) 0004), so every agent works with [AI](glossary.md#ai)
switched off and [CI](glossary.md#ci) never calls a model.

## 2. Check every hand-off, not only the last answer

In a run of nine agents, a wrong field at step two surfaces as a strange result at step seven. The
fix is the same as for services: a contract at every boundary. `src/handoffs.ts` holds a zod schema for what each step passes the next. The steps go from story to conditions, plan and spec, then from a run to triage, a [bug](glossary.md#bug) or a heal, and the release note. `tests/handoffs.test.ts` keeps a valid and an invalid example of each. The supervisor (`src/supervisor.ts`) checks both sides of every
sub-agent call, so a sub-agent that drifts is refused where it drifted.

Where a decision matters, rules make it and the model only words it. The release gates
(`src/orchestrate/gates.ts`) say pass, fail or open from what the steps found. The release agent writes the note around them, so a fluent model cannot talk a failed gate into a go.

## 3. A long run must survive a crash and explain itself afterwards

An orchestrated run (`pnpm aiqa orchestrate --story <file>`) can take an hour with a local model, and
a test of it has to be able to stop it half-way. The workflow engine (`src/workflow/`) runs a plan of
typed steps one at a time and writes a checkpoint after each (`.aiqa/runs/<id>/state.json`), so
`--resume <id>` carries on from the first unfinished step. A unit test proves it: a three-step run stopped after step two resumes and ends with the same results as one that never
stopped (`tests/workflow.test.ts`).

To find out afterwards why a run went the way it did, there are three records:

- **The run log** (`.aiqa/agents/runs.jsonl`): every agent call with its input, tool calls, answer,
  prompt version (`triage@1`), model, steps, tokens and time.
- **The step log** (`.aiqa/runs/<id>/steps.jsonl`) and each step's evidence beside it.
- **A [trace](glossary.md#trace)** with a span per step and per tool call, by OpenTelemetry's Gen AI conventions
  (`src/tracing.ts`), in `.aiqa/agents/spans.jsonl` and in Tempo when the stack is up.

A risky step (writing specs, starting browsers) waits for a person, who sees the step, why the plan
wants it and what the run has found so far.

## 4. Score the whole task, and what it cost

An agent's answer can be right while the job fails, or the job can succeed at five times the cost.
So the evals here work at three levels:

- **One answer, exactly:** labelled cases per agent, such as 34 failures for Triage. CI runs them on rules and scripted models, and the laptop on the real model, each with a gate.
- **One answer, judged:** a second model scores prose against a rubric (`src/judge.ts`). A judge that
  likes everything measures nothing, so each rubric has a good and a poor sample, and the scores
  count only when the judge tells them apart.
- **The whole task:** `aiqa agents eval tasks` takes twelve labelled failures through Triage and, for a product failure, the bug agent (`src/evals/tasks.ts`). Each is scored on whether it ended right, on model steps, tokens and minutes. Tool-call accuracy counts the calls that ran cleanly and did not repeat. The nightly records them and the web app's agents page charts them, so a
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

## Concept: contracts between steps

### What it is

A hand-off is the moment when one step gives its result to the next. A hand-off contract is a
schema that both sides check at that moment.

### Why we need it

In a chain of nine steps, a wrong field at step two shows up as nonsense at step seven. You then
search in the wrong place. A check at each border stops the run where it went wrong.

### Simple explanation

Describe what each step passes on, and check it on both sides:

```ts
// A sketch of the pattern in handoffs.ts.
const triageToBug = z.object({
  testId: z.string().min(1),
  label: z.literal('product'),
  evidence: z.array(z.string()).min(1),
});
const input = triageToBug.parse(result);
```

### Analogy

A relay race. The stick is handed over in a marked zone, and the judges look there. The comparison
stops at content: a stick is always the same, and a message can be the right shape with the wrong
meaning.

### Diagram

```mermaid
flowchart LR
  A[Story step] -->|checked| B[Plan step]
  B -->|checked| C[Spec step]
  C -->|checked| D[Triage step]
  D -->|checked| E[Bug report]
  B -. bad field: stop here .-> X[Clear error]
```

### Real-world example

A hospital hands a patient from one shift to the next with a fixed form. The form exists because
"I am sure I mentioned it" was not good enough.

### Enterprise and production example

When several teams own the agents of one flow, the schemas are the agreement between them. A
change to a schema is reviewed by both sides, like a change to an [API](glossary.md#api).

### In this repository

- [`handoffs.ts`](../../packages/ai-agents/src/handoffs.ts) holds the schema of each hand-off.
- [`handoffs.test.ts`](../../packages/ai-agents/tests/handoffs.test.ts) keeps one valid and one invalid
  example of each.
- [`supervisor.ts`](../../packages/ai-agents/src/supervisor.ts) checks both sides of every call to a
  sub-agent.

### When to use it and when not to

- Use it between any two steps where a model produced the data.
- Use it when a run is long or costly to repeat.
- Do not use it as a check of meaning; a schema accepts a wrong label that has the right type.

### Advantages and disadvantages

| Advantages                              | Disadvantages                                      |
| --------------------------------------- | -------------------------------------------------- |
| A failure is reported where it happened | More schemas to maintain                           |
| Each step can be tested alone           | A strict schema can stop a run over a small detail |

### Common mistakes

1. Passing free text between steps.
2. Filling a missing field with a guess, so that the run goes on.
3. Keeping only valid examples. The invalid one proves that the check works.

### Best practices

- Make fields required unless a step can really do without them.
- Name the hand-off in the error message.
- Let rules make decisions, and let the model write the words.

### Production recommendations

Log each refused hand-off with its step and the field. If one step is refused often, its prompt or
model needs work.

### Told three ways

- **To a junior engineer:** check the parcel each time it changes hands.
- **To a senior engineer:** treat agent boundaries like service boundaries: typed contracts,
  validated on both sides, with negative examples.
- **In an interview:** "Every hand-off between our agents has a zod schema, checked by both sides.
  A bad field stops the run at the step that made it. The tests keep a valid and an invalid
  example of each, so I know that the check can fail."

### Questions

- **Interview:** Why check on both sides?
  <details><summary>Answer</summary>The sender finds its own mistake early, and the receiver is safe even from a new sender.</details>
- **Coding:** Give an invalid example for a hand-off that needs evidence.
  <details><summary>Answer</summary>The same object with `evidence: []`, which must be refused.</details>
- **Scenario:** A run ends with an empty [bug report](glossary.md#bug-report) and no error. What is missing?
  <details><summary>Answer</summary>A required field in the schema between triage and the bug step.</details>

## Concept: checkpoints and resuming

### What it is

A checkpoint is a saved state after a finished step. Resuming means starting again from the last
checkpoint instead of from the beginning.

### Why we need it

A run with a local model can take an hour. If a crash in the last step costs the whole hour,
people stop using it, and nobody can test the last step.

### Simple explanation

After each step, write its result to a file. On resume, read the file, skip what is done, and go
on with the first step that is not. The test compares a stopped and resumed run with one that
never stopped.

### Analogy

A bookmark. You do not read from page one after each break. The comparison stops at side effects:
a book does not mind if you read a page twice, but an e-mail that is sent twice does.

### Diagram

```mermaid
sequenceDiagram
  participant U as Person
  participant W as Workflow
  participant F as Checkpoint file
  W->>F: step 1 done
  W->>F: step 2 done
  Note over W: crash
  U->>W: resume
  W->>F: what is done?
  F-->>W: steps 1 and 2
  W->>F: step 3 done
```

### Real-world example

A large download goes on after the train leaves the tunnel. Without that, nobody would download
anything on a train.

### Enterprise and production example

Long jobs in companies must survive a restart of the machine, since updates happen every week. The
person on call resumes the job with one command and its id.

### In this repository

- [`checkpoint.ts`](../../packages/ai-agents/src/workflow/checkpoint.ts) writes the state after each step.
- [`workflow.test.ts`](../../packages/ai-agents/tests/workflow.test.ts) stops a run after step two and
  compares the results.
- `pnpm aiqa orchestrate --resume <id>` continues a run.

### When to use it and when not to

- Use it when a run takes minutes or costs money.
- Use it when a person must approve a step, perhaps tomorrow.
- Do not use it for a short script; run it again.

### Advantages and disadvantages

| Advantages                        | Disadvantages                    |
| --------------------------------- | -------------------------------- |
| A crash costs one step            | Saved state can be out of date   |
| The last step can be tested alone | Each step must be safe to repeat |

### Common mistakes

1. Saving only at the end.
2. Resuming after the input has changed, without noticing.
3. Steps that write to the outside world and are not safe to repeat.

### Best practices

- Store the input with the checkpoint and compare it on resume.
- Test a stop after each step, not only one.
- Show which steps were skipped and which were run.

### Production recommendations

Delete old checkpoints after a set time, and keep secrets out of them. Decide who may resume a run
that another person started.

### Told three ways

- **To a junior engineer:** save after every step, so you can go on where you stopped.
- **To a senior engineer:** persist state per step, make steps idempotent, and assert that resumed
  and uninterrupted runs give equal results.
- **In an interview:** "Our workflow writes a checkpoint after each step, so a run can be resumed
  by its id. The test stops a run after step two, resumes it, and expects the same result as a run
  that never stopped."

### Questions

- **Interview:** Which kind of step is dangerous to repeat?
  <details><summary>Answer</summary>One that changes the outside world, such as sending a message. It must check first whether it was done.</details>
- **Coding:** Describe the test for resuming.
  <details><summary>Answer</summary>Run three steps without a stop. Run them again with a stop after two, then resume. Compare the final results.</details>
- **Scenario:** A resumed run gives a different result. Name a cause.
  <details><summary>Answer</summary>The input or the model changed between the two parts, or a step used the current time.</details>

## Concept: scoring the whole job

### What it is

A task evaluation gives an agent a complete job and scores the end result: did it end right, how
many steps did it take, and what did it cost?

### Why we need it

Each answer can be good while the job fails, because the steps do not fit together. Or the job
succeeds at five times the cost. A score per answer shows neither.

### Simple explanation

Choose a few real jobs whose right ending a person has written down. Run the agents on them. Count
the jobs that ended right, and record the steps, the tokens and the minutes. Compare with the last
run.

### Analogy

A cooking exam. Each dish may be fine, and the guests still wait two hours. The exam scores the
evening. The comparison stops at taste: here a person has fixed the right ending beforehand.

### Diagram

```mermaid
flowchart LR
  J[12 labelled jobs] --> A[Agents work]
  A --> E{Ended right?}
  E --> S[Share of jobs]
  A --> K[Steps, tokens, minutes]
  S --> N[Nightly chart]
  K --> N
```

### Real-world example

A delivery service is not judged by how well each driver steers. It is judged by the parcels that
arrive on the right day, and by what each one costs.

### Enterprise and production example

Before a model upgrade, teams run the same jobs with both models. A cheaper model that ends two
jobs fewer may be the wrong saving, or the right one. The numbers make it a decision.

### In this repository

- [`tasks.ts`](../../packages/ai-agents/src/evals/tasks.ts) takes twelve labelled failures from
  triage to a bug report.
- `pnpm aiqa agents eval tasks` runs them with your model; CI never calls one.
- On 23 December 2026 a reordered triage prompt moved the score from 6 of 12 to 10 of 12.

### When to use it and when not to

- Use it when several steps or agents work together.
- Use it before you change a model, a prompt or the order of the steps.
- Do not rely only on the jobs you used to write the prompt; new jobs may score lower.

### Advantages and disadvantages

| Advantages                       | Disadvantages                  |
| -------------------------------- | ------------------------------ |
| Measures what a user cares about | Slow, and needs a real model   |
| Shows cost beside quality        | A few jobs give a rough number |

### Common mistakes

1. Changing the expected ending to suit the agent.
2. Reporting a share without the number of jobs. 50% of two says little.
3. Ignoring the cost because the score went up.

### Best practices

- Keep the expected endings under review, like tests.
- Read each failed job before changing the prompt.
- Change one thing between two runs.

### Production recommendations

Run the jobs on a schedule and draw quality and cost as two lines. Set a gate, and name the person
who looks when it is missed.

### Told three ways

- **To a junior engineer:** judge the finished job, and what it cost.
- **To a senior engineer:** end-state success, tool-call accuracy and cost per task, versioned by
  prompt and model; beware of tuning on the test set.
- **In an interview:** "We score whole jobs: twelve failures from triage to a bug report. We
  record how each ended, the tool calls, the tokens and the minutes. A new prompt raised it from
  six to ten of twelve. I also say that it was tuned on those cases, so new ones may score lower."

### Questions

- **Interview:** Why is a good score per answer not enough?
  <details><summary>Answer</summary>The steps may not fit together, or the job may cost too much.</details>
- **Coding:** Name four numbers to record for each job.
  <details><summary>Answer</summary>Ended right or not, the share of good tool calls, tokens, and minutes.</details>
- **Scenario:** The score rises and the cost triples. What do you report?
  <details><summary>Answer</summary>Both numbers, with the reason for the extra cost, and let the team decide.</details>

## Exercises

1. Write a scripted model turn that calls a tool for ever, and say what must stop it.
2. Pick a hand-off and write an invalid example.
3. Say which three records you would open to explain a strange run.

## Hands-on lab

Run the agent tests; they need no model. A correct result: all pass, and you can find the test
that stops a run half-way and resumes it. The last command needs a local model and takes several
minutes.

Commands:

```bash
pnpm vitest run packages/ai-agents                    # scripted models only
pnpm aiqa agents log                                  # what earlier runs did
AI_ENABLED=true pnpm aiqa agents eval tasks           # whole jobs, with your local model
```

## Mini project

Design an agent on paper that sorts support mails. Write its tool budget, its answer schema and
one hostile mail. Then describe five labelled jobs and how each should end.

## Quiz

`pnpm aiqa quiz --topic agents` asks more questions on this subject. Three to start with:

1. Where do an agent's limits belong? <details><summary>Answer</summary>In code around the model, where a test can check them.</details>
2. What does a resumed run skip? <details><summary>Answer</summary>Every step that has a checkpoint.</details>
3. What does a task evaluation add? <details><summary>Answer</summary>Whether the whole job ended right, and what it cost.</details>

## Flashcards

| Front             | Back                                 |
| ----------------- | ------------------------------------ |
| Hand-off contract | A schema that both sides check       |
| Checkpoint        | Saved state after a finished step    |
| Tool budget       | The most tool calls one run may make |
| Task evaluation   | A score for a complete job           |

## Summary

Keep limits in code. Check every hand-off. Save after each step. Score the finished job together
with its cost.

## Revision

In a week, explain why a wrong field at step two is hard to find at step seven, and what prevents
it.

## See also

- ADRs [0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md) and
  [0021](../adr/0021-agent-runtime-patterns.md).
- [Test agents](11-test-agents.md), for the agents that write tests.
- Next: [Integrations and delivery](16-integrations-and-delivery.md).
