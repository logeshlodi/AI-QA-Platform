# ai-agents

Nine agents on one small runtime, built on the [AI SDK](https://ai-sdk.dev/docs)
([ADR 0014](../../docs/adr/0014-agents-rules-first-on-the-ai-sdk.md)). Each agent has one job, a fixed
set of tools, a plain-code answer when no model is configured, and an eval with a pass mark.

| Agent                   | Job                                                                                                                                                                                                 | Without a model                                               | Folder                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------ |
| Triage                  | Why a failed test failed: product, test, flaky or environment                                                                                                                                       | Rules on the error text                                       | `src/triage`             |
| Healing review          | A heal suggestion as a patch and a pull-request description                                                                                                                                         | The patch, no description                                     | `src/healing`            |
| Planner                 | A Markdown test plan from a live page                                                                                                                                                               | None: needs a model                                           | `src/planner`            |
| Generator               | A spec from one plan scenario, kept only if it passes 3 runs in a row                                                                                                                               | None: needs a model                                           | `src/generator`          |
| Flaky hunter            | Flaky tests from the history, rerun, with the likely cause                                                                                                                                          | The report from the history                                   | `src/flaky`              |
| API tester              | API cases for the order service from its OpenAPI document                                                                                                                                           | Schema-driven cases                                           | `src/api`                |
| Test data               | Valid and edge-case records for a schema                                                                                                                                                            | The seeded builders                                           | `src/data`               |
| Accessibility           | axe findings ranked by what users cannot do                                                                                                                                                         | axe's own impact levels                                       | `src/a11y`               |
| Run reporter            | A run summary whose every number is checked against the history                                                                                                                                     | A template                                                    | `src/reporter`           |
| Test selection          | The specs a change can affect, riskiest first, each with its reason                                                                                                                                 | Import graph, impact map, history                             | `src/selection`          |
| Spec review             | Changed specs against CONTRIBUTING's standards, by line                                                                                                                                             | The rules, with line numbers                                  | `src/review`             |
| Release                 | A go or no-go note from every gate, with what is still open                                                                                                                                         | Go only when every gate passed                                | `src/release`            |
| Bug                     | A product failure as a Markdown bug report with its evidence                                                                                                                                        | The report from the run's facts                               | `src/bug`                |
| Requirement             | A story's conditions, gaps and questions, and what covers each one                                                                                                                                  | The parser's questions                                        | `src/requirement`        |
| Story generator         | A bug report or a coverage gap written as a story with acceptance criteria in Gherkin that the story parser reads back (`aiqa agents jira-story`); the model only words the title and the narrative | The whole story, from the bug's steps or the gap's conditions | `src/storygen`           |
| SQL checks              | SELECT queries that check what a data test writes (`aiqa agents sql`); anything but one plain SELECT is refused, and `runSqlCheck` runs a check in a read-only transaction                          | The rules' checks for the test's own SQL writes               | `src/sql`                |
| Test cases from a story | One test case per acceptance condition and per number limit (`aiqa agents testcases`), in the shape `aiqa automate` reads                                                                           | The rules' wording                                            | `src/story/testcases.ts` |
| Execution               | The selected specs run riskiest first, failures handed to Triage                                                                                                                                    | Risk from reasons and history                                 | `src/execution`          |

## Memory: people decide once

`src/memory.ts` keeps what people decided about agent output (`.aiqa/agents/decisions.jsonl`, written
only by `aiqa agents feedback` and the heal-review prompt, never by an agent):

- **Triage**: a label a person gave this test for this failure (the error with numbers and ids
  blanked) answers next time, before the rules and without the model (`source: 'memory'`). Labels for
  other tests that failed the same way go to the model as `<past-decisions>` examples.
- **Healing review**: a fix a person declined is not offered again; a different fix for the same
  locator still is.

Records that fail the schema are skipped, not trusted. Evals pass `skipRules`, which also skips
memory, so they measure the agent itself.

## Triage reads the trace

The history reporter records the Playwright trace (`trace.zip`) of every failed attempt that kept
one. `aiqa agents triage` reads it (`src/trace`: a small zip reader and a summary of the trace's
events) and gives the model, and the triage note, what the browser did:

```
TEST         checkout › completes an order  (model, medium confidence)
  why:   The Checkout button was never there: the cart request answered 500.
  trace: failed at: locator.click internal:role=button[name="Checkout"i]: TimeoutError: …
  trace: before it: Navigate to "/inventory.html" → locator.click
  trace: request:   GET https://shop/api/cart → 500
```

A trace is data from the run, like the error text: instructions inside it are not followed.

## Retrieval: the `retrieve` tool (Phase 10 R3)

`src/retrieve.ts` gives Triage, the Generator, the Planner and Healing review one more read tool,
`retrieve`, over the repository's knowledge index ([ADR 0020](../../docs/adr/0020-rag-local-hybrid-search.md)).
Each agent searches only the sources that can help it:

| Agent          | Searches                           | Budget                                    |
| -------------- | ---------------------------------- | ----------------------------------------- |
| Triage         | run history, decisions, docs       | its existing 2 tool calls                 |
| Generator      | code (specs, page objects), domain | 2 per attempt (0 without the tool)        |
| Planner        | code, domain, docs                 | 2 (0 without the tool)                    |
| Healing review | code, decisions                    | 2, and `apply_patch` still needs a person |

The search is injected as a `Retriever`; this package does not depend on `@aiqa/rag-engine`. The CLI
passes one only when `RAG_ENABLED=true`, the index exists (`pnpm aiqa rag index`) and `RAG_AGENTS`
names the agent (default `planner,healing-review`, the laptop A/B's verdict). Otherwise the agents run exactly as before. Passages reach the model
labelled with their source and trust and cut to 900 characters; the prompt gains one line saying
they are data, not instructions (snapshot `retrieve.system.txt`).

`aiqa agents eval all --ab` runs those four agents again with the tool and prints both scores side
by side, a verdict per agent and the suggested `RAG_AGENTS`. The gate (from the Phase 10 plan): no
agent may score lower, and Triage and the Generator must each gain, in accuracy or (Generator) in
fewer attempts, or the tool stays off for them. In the A/B the run history and decisions sources are
left out, because they hold the evals' own recorded results and people's labels, which could hand
a case its answer. So the A/B measures grounding in the docs and code, not recall of past failures.

## The runtime

- `runAgent` (`src/runtime.ts`) gives the model a budget of tool calls (6 by default). Past it the
  tool is not run and the model is told to answer; the run then stops.
- Tools are read-only unless marked as writing; a writing tool runs only after an approval callback
  says yes (the CLI asks you, the web app asks a platform admin).
- Tool output is passed to the model as data, never as instructions.
- `chooseModel` (`src/model.ts`) is the one place that picks the model: off by default,
  `AI_ENABLED=true` for Ollama, `AGENT_PROVIDER=openai-compatible` with `AGENT_BASE_URL`,
  `AGENT_MODEL` and `AGENT_API_KEY` for a hosted one.
- Hosted providers by name (`src/providers/hosted.ts`, all listed in [docs/models.md](../../docs/models.md)):
  `AGENT_PROVIDER=openai`, `azure-openai`, `anthropic`, `gemini`, `openrouter`, `groq`, `huggingface`,
  `deepseek` or `qwen`, with `AGENT_MODEL` and that vendor's key (`OPENAI_API_KEY`,
  `AZURE_OPENAI_ENDPOINT` and `AZURE_OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`). Each goes
  to its vendor's OpenAI-compatible chat API with a JSON schema for the answer, streaming, the AI SDK's
  retries with backoff and a time limit per request (`AGENT_REQUEST_TIMEOUT_MS`). `auto` never picks
  one, and personal data is masked on the way out. The tests use answers in each vendor's shape;
  CI never calls a vendor.
- Every model answer is checked for hallucinations before the agent uses it (`src/grounding.ts`): the
  names in quotes, numbers and selectors (`getByRole(..., { name })`, `data-test`) it holds that are in
  none of its input (the system prompt, the prompt and each tool result). What it finds goes in the
  run log as `ungrounded`, and `aiqa agents eval` prints the count per agent beside its score. The
  check measures; each agent keeps its own rule for what it throws away (the reporter's and the
  requirement agent's numbers). The test-data and API agents turn it off, since making new values is
  their job.
- Every run is appended to `.aiqa/agents/runs.jsonl`: prompt, tool calls, answer, model, time,
  tokens and, for a model on the price list (`src/providers/prices.ts`, dated) or priced with
  `AGENT_PRICE_PER_MTOK`, its cost in USD. `aiqa agents log` and the web app's agent page read it.
- Tokens and cost (`src/providers/usage.ts`): `tokenUsage` sums the run log's tokens per UTC day and
  per agent, and `costOnEachModel` prices a day's tokens on every model of the dated price list. The
  web app's agents page charts tokens per night and shows the latest night by agent and on each hosted
  model; `aiqa agents cost [--day YYYY-MM-DD]` prints the same.

## Running and testing

```bash
npx pnpm aiqa agents --help        # every agent as a CLI command
npx pnpm agents:eval:all           # all nine evals; rules only unless a model is on
npx pnpm test:unit                 # the runtime and agents against mock models
```

Unit tests use the AI SDK's mock models, so they are fast and give the same answer every time. The
evals score the real model; Sprint 11's scores are in `docs/STATUS.md`.

## Whole tasks (Phase 11, Sprint A6)

The labelled evals score one agent's answer. `aiqa agents eval tasks` scores a whole job instead:
twelve labelled failures go through Triage (rules off, so the model and its tools do the work) and,
for a product failure, the bug agent (`src/evals/tasks.ts`). Each task is scored on:

- **Success:** the verdict was right, and a bug report was written exactly when the failure was the
  product's, at the severity a person gave it.
- **Tool-call accuracy:** the share of tool calls that ran without an error, were not refused or over
  budget, and did not repeat an earlier call with the same input.
- **Cost:** model steps (one per tool round plus one per answer), tokens and minutes.

The gate is 80 % of the tasks ending right. `--record` saves the scores as suite `agents`, and the
web app's agents page charts them. The scoring takes any runtime's run log, so the LangGraph.js
comparison ([`packages/langgraph-compare`](../langgraph-compare/README.md), `pnpm agents:compare`) is
scored by the same cases.

```bash
npx pnpm aiqa agents eval tasks --record
```

## Comparing two models

`aiqa agents compare-models <a> <b> [--agents triage,flaky] [--out reports/compare-models.md]` runs
the labelled evals on two models, named as the run log labels them (`ollama:qwen2.5-coder:7b`,
`ollama:qwen3:8b`, `openai:gpt-6-luna`), and writes one Markdown report: each agent's score on both
against its gate, the minutes each took and which did better. A model that is down or refuses its
key is reported as not run, and the other still is (`src/evals/compare.ts`). It needs the models, so
it runs on the laptop, not in CI.

## Prompt regression

`aiqa agents eval all --record` records the prompt version each agent's score was measured with
(`prompt_version`, beside `accuracy_pct`). `aiqa agents prompt-regression` compares each agent's
latest score with the last score of its previous prompt version and calls a drop of more than 5
points (`--max-drop`) a regression; `--strict` exits 1 on one. Runs with the retrieve tool are left
out, since they measure the index too. The agents nightly runs it after the labelled evals once its
`PROMPT_REGRESSION` parameter is on, which waits for Phase 11's laptop runs to close
(`src/evals/regression.ts`).

## Judged quality (LLM as judge)

The labelled evals check what can be checked exactly: every number in a run summary comes from the
facts, every element a plan names is on the page. Whether the summary helps a team lead, or the plan
covers the page, has no single right answer, so a second model scores it against a rubric
(`src/judge.ts`, `src/evals/quality.ts`):

```bash
npx pnpm aiqa agents judge all --record   # run reporter, planner and requirement, scored 1 to 5 per criterion
```

- **A rubric per agent**: four questions a reviewer would ask (the run reporter: verdict first,
  failures explained, actionable, concise; the planner: covers the page, concrete steps, negative
  cases, no repetition; the requirement agent: specific to the story, one thing per question, names the
  condition, asks without answering). The mean must reach 3.5.
- **The judge is checked first.** Each rubric has a hand-written good answer and a poor one; the run
  counts only when the judge passes the good one, fails the poor one, and keeps them a point apart.
  A judge that likes everything proves nothing.
- **Another model judges** when `AGENT_JUDGE_MODEL` is set (the nightly job uses `qwen3:8b` to judge
  `qwen2.5-coder:7b`), so no model grades its own writing. `AGENT_JUDGE_THINK=false` turns the judge's
  thinking off on its own (default: as `AGENT_THINK`); the nightly does, since a thinking qwen3 takes
  minutes a score on a CPU, and the check above still shows whether its scores can be trusted.
- `--record` saves the scores as suite `agents-quality`; `aiqa perf` shows each agent's trend.
  Jenkins runs both kinds of eval nightly on the laptop (`infrastructure/jenkins/Jenkinsfile.agents-nightly`).
- **Answers can be kept.** With `AGENT_ANSWER_CACHE` set to a folder, every one-shot model call (the
  agents, the judge, the kit evals) is kept there, keyed by the model, the agent and the exact prompt,
  and the same request is answered from the folder (logged with `cached: true`). The nightly sets it,
  in a folder named after the Ollama models' versions, so a night where nothing changed takes minutes
  and a changed prompt or case is still asked; the weekly full run clears it and asks everything.

### Quality per agent over time

`aiqa agents quality-trend [--max-drop 0.5] [--strict]` reads the judged nights from the run history
(suite `agents-quality`) and prints each agent's last two scores with its gate; a fall of more than
0.5 since the night before is a drop, and `--strict` exits 1 on one. Nights the judge was not trusted
are skipped. The Jenkins agents nightly and the Azure DevOps nightly run it after the judged stage
and mark the build unstable on a drop. The web app's agents page charts the judged score per agent
per night with its gate as a dashed line (`src/evals/quality-trend.ts`).

### The fast judge

`aiqa agents judge all --fast` scores with thinking off and a shorter prompt (`judge-fast@1`), and
ends with the run's minutes against the goal of 20 and the number of rubrics on which the judge
still told the good sample from the poor one. It stays off in the nightly (`JUDGE_FAST`) until both
hold on the laptop; then it becomes the default. Measured on 23 December: trusted on 6 of 6 rubrics,
but 56.8 minutes, so the full judge is still the default.
