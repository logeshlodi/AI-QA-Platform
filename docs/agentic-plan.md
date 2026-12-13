# Phase 11 plan: agentic AI and test case to automation

Date: 13 Dec 2026. Status: proposed, Sprint A0 in progress.

Phase 10 gave the agents a memory they can search: the knowledge index, hybrid search and cited
answers ([ADR 0020](adr/0020-rag-local-hybrid-search.md)). Phase 11 makes the agents work together.
A story or a pasted test case goes in; a plan, a generated and reviewed spec, a run, a triage, a bug
report or a release note comes out, with every step logged and a person approving anything that
writes.

## Where this phase comes from

The enhancement roadmap (30 Nov 2026) has 13 phases. Its Phase 11 is "RAG pipeline, knowledge base,
agentic AI and test case to automation". The RAG half of it was built first, as this repository's
Phase 10 (Sprints R0 to R4, pull requests 49 to 55). This plan covers the rest of it:

| Roadmap item                                                                       | Where it is                     |
| ---------------------------------------------------------------------------------- | ------------------------------- |
| pgvector store, chunking, embeddings, hybrid search, cited answers, "Ask the docs" | Done in Phase 10                |
| Loaders for PDF, DOCX and HTML; metadata filters; query rewriting; a reranker      | Sprint A5                       |
| Domain JSONL lookups first, vector search second                                   | Sprint A5                       |
| RAG evals nightly: context precision and recall, faithfulness, answer relevance    | Sprint A5 (recall@5 done in R2) |
| Requirement, execution, bug and release agents                                     | Sprint A2                       |
| Agentic patterns, agent memory with checkpoints, hand-off contracts, tracing       | Sprints A0 and A1               |
| Orchestration: requirement to release note in one run                              | Sprint A3                       |
| Test case to reviewed automation                                                   | Sprint A4                       |
| Our runtime against LangGraph.js; agent evals                                      | Sprint A6                       |
| Loaders for Jira, Confluence and GitHub Wiki                                       | Phase 12 (integrations)         |

The roadmap's Phase 10 ("Gen AI features and AI evaluation") was not built: the RAG work took the
number 10. Its last block, "Gen AI foundations, added for the agentic work in Phase 11", is needed
here, so Sprint A0 builds it, together with the story parser the requirement agent depends on. The
rest of that phase is listed under [Carried over](#carried-over-from-the-roadmaps-phase-10) and is
the first open question.

## Rules this phase keeps

- **One phase at a time, nothing breaks.** Each sprint is one or more pull requests based on `main`
  (never on another pull request's branch), merged by you, and green in GitHub Actions before the
  next one starts. Live-model checks run on the laptop, in Jenkins' agents nightly and Azure DevOps'
  nightly, as the agent evals do now.
- **Open source only.** No new paid or hosted service. Every new npm package is named in its pull
  request with its licence and checked by `pnpm security:licences`.
- **AI stays optional (ADR 0004).** Every new agent has a rules-only path, and CI runs everything with
  the Fake and scripted models. Nothing in this phase calls a hosted model.
- **People approve writes (ADR 0014).** An agent proposes; a person approves anything that writes a
  file, a branch or a report outside `.aiqa/`.
- **Phase 10's laptop runs stay untouched.** The R0 to R4 gates below are still being measured, so
  nothing in Sprints A0 to A4 changes `rag-engine`'s defaults, and Sprint A5 starts only after those
  gates close.
- **Real, always-live public targets.** Generated specs run against SauceDemo, Restful-Booker and
  Playwright's demo sites, plus our own order service and web app.

## What is still open from Phase 10

The rule is that a phase starts when the one before it is green in every pipeline. You asked to start
Phase 11 now, so these stay open beside it and are tracked in [STATUS.md](STATUS.md):

| Gate                                                                  | Who runs it                    |
| --------------------------------------------------------------------- | ------------------------------ |
| R0: the spike table and a pick of embedding model                     | You, on the laptop with Ollama |
| R1: full index under 5 minutes, re-index after one edit under 30 s    | You, on the laptop             |
| R2: recall@5 of at least 80 % with the model                          | You, on the laptop             |
| R3: no agent worse with retrieval; Triage and the Generator better    | You, on the laptop             |
| R4: pgvector contract in `pnpm stack:test`, Jenkins and Azure DevOps  | You, on the laptop             |
| Azure DevOps nightly: the Android set-up step (build 83's log needed) | You, then a fix                |
| UI shard 3 on `main`: the SauceDemo menu Escape test fails on and off | A fix in Sprint A0             |

## Sprints

Each sprint lists what it delivers and the gate that closes it. Days are working days, as in the
roadmap (10 to 12 for the whole phase).

### A0. Foundations (2 days)

- **Prompt library with versions.** Every agent's system prompt becomes a named template with an id
  and a version (`triage@3`), kept in one place. Each run record in `.aiqa/agents/runs.jsonl` gains
  `prompt` (id and version), so evals and the admin area can tell which prompt gave which answer. The
  existing prompt snapshots keep catching changes made by accident.
- **Guardrails in code** (`packages/ai-agents/src/guardrails/`):
  - PII masking on the way in and out: email addresses, phone numbers, card numbers (Luhn-checked),
    IBANs, JWTs and bearer tokens, replaced by labelled placeholders before a prompt is built and
    checked again in the answer.
  - Prompt-injection detection on tool results and page text: known instruction patterns are flagged
    and the text is passed on as quoted data, never as instructions.
  - Budgets per run: tokens and tool calls, with a clear stop reason when one runs out.
  - A refusal path: an agent that cannot answer safely returns a typed refusal that every caller
    handles, instead of throwing.
- **Hand-off contracts.** A zod schema for what each agent passes to the next (story to conditions,
  conditions to plan, plan to spec, run to triage, triage to bug or heal, gates to release note),
  tested the same way `contracts.ts` tests agent outputs today.
- **Story parser.** A user story with acceptance criteria in (plain text, Gherkin or Markdown);
  testable conditions, gaps and questions out. Rules first (Given/When/Then, "should" and "must"
  sentences, numbers and limits), the model only to word the gaps.
- **The flaky SauceDemo Escape test** on `main`, fixed or quarantined with the reason.

Gate: unit and contract tests green in CI; a planted card number and a planted "ignore your
instructions" line in a fixture are masked and flagged; every run record carries a prompt version.

### A1. Agent runtime patterns (2 days)

- **Planner and executor:** a plan of typed steps, run one at a time, re-planned when a step fails.
- **Reflection:** a critic pass that scores an answer against the agent's rubric and asks for one
  retry when it falls short.
- **Supervisor with sub-agents:** one agent hands parts of a task to others through the hand-off
  contracts, inside a shared budget.
- **Human approval before risky steps:** the runtime's existing approver, now asked per step with the
  step's evidence.
- **Checkpoints:** run state written after every step to `.aiqa/runs/<id>/`, so `--resume <id>`
  carries on after a crash (as the incremental-execution skill does).
- **Tracing:** every step as an OpenTelemetry span with the Gen AI conventions (`gen_ai.*`
  attributes), sent to Tempo in the stack and to the run log everywhere else.
- **Agents as MCP tools:** the read-only agents exposed through the MCP server; write agents only
  through chat, with approval.

Gate: a scripted three-step run is killed after step two and resumes from its checkpoint with the
same result; its trace shows every step in Tempo (`pnpm stack:test`).

### A2. Four new agents (2 days)

| Agent       | Input                            | Output                                                                    |
| ----------- | -------------------------------- | ------------------------------------------------------------------------- |
| Requirement | A story                          | Conditions, gaps and questions, with the docs and specs that cover them   |
| Execution   | Changed files or a plan          | What to run (selection and risk), the run, failures handed to Triage      |
| Bug         | A failure Triage calls "product" | A bug report with evidence (trace, screenshots, logs, steps), as Markdown |
| Release     | Every gate's result              | A go or no-go note with the reasons and what is still open                |

Each has a rules-only path, an output contract, labelled evals and a judge gate, like the nine
agents already here. The bug agent writes Markdown files only; filing them in a tracker is Phase 12.

Gate: each new agent's evals pass offline in CI and at or above its gate with the model on the
laptop.

### A3. Orchestration (1 to 2 days)

- `pnpm aiqa orchestrate --story <file>`: requirement, plan, generate, execute, triage, heal, report
  and release as one run, with hand-offs, approvals and a log of each step.
- A page in the web app that shows a run moving through its steps, with each step's evidence.

Gate (the roadmap's): one story goes from requirement to release note in a single orchestrated run,
every step logged.

### A4. Test case to automation (3 days)

Paste a test case and get back a reviewed spec, or a bug report with evidence.

- **Ways in:** `pnpm aiqa automate <file>`, a paste box in the web app, and a prompt for Copilot,
  Claude Code and Codex through `ai-kit`. Jira story ids come with Phase 12.
- **Formats read:** plain manual steps, Gherkin, CSV, Excel, and TestRail and Xray exports. Each
  becomes one structured test case (preconditions, steps, data, expected results), shown back before
  anything is generated.
- **Mapping:** the knowledge index and "find a similar test" pick the target app, the page objects,
  the fixtures and the data; a live accessibility snapshot fills in locators for pages not yet
  covered.
- **Generation in this repository's style:** spec, page objects, data builders and tags. Every
  expected result becomes at least one assertion, recorded in a map from steps to assertions.
- **Checks before any run:** type-check, lint and the review rules (no fixed waits, role locators, no
  secrets, allowed targets only).
- **Run and fix:** Chromium first with trace and video; Triage separates script problems (healed or
  regenerated, up to three tries, then it stops and says why) from product bugs (the bug agent).
- **Review:** the review agent and the `playwright-spec-review` skill, then a judge scores coverage
  of expected results, locator quality, readability and independence.
- **Evidence pack for your approval:** the parsed test case, the step-to-assertion map, the diff, the
  run result, the trace and the review score. Approval writes a local branch and a patch.
- **Evals:** 20 labelled test cases against SauceDemo, Restful-Booker and the Playwright demo sites,
  tracked nightly: first-time pass rate, success within three tries, review score, minutes and tokens
  per case.

Gate (the roadmap's): 15 of the 20 labelled test cases reach an approved change without hand edits,
on the laptop's model.

### A5. RAG depth (2 days, after Phase 10's gates close)

Additive only: the defaults Phase 10 measured stay as they are.

- Loaders for PDF, DOCX and HTML, behind the same source allow-list.
- Metadata filters (source, kind, date) in `rag search` and the MCP tool.
- Query rewriting and multi-query retrieval, off by default.
- A local cross-encoder reranker through Transformers.js, off by default, kept only if the eval shows
  a gain.
- Structured lookups over `memories/repo/domain` first (service to endpoints, events and rules), then
  vector search, both cited.
- RAG evals nightly with a gate: context precision and recall, faithfulness and answer relevance.

Gate: no measure in `pnpm rag:eval` drops; each new option is kept only where it raises one.

### A6. Proof and learning (1 to 2 days)

- Our runtime against LangGraph.js on one workflow (a failure to a bug report), in an example
  package, with the winner and the reasons in an ADR.
- Agent evals that score the whole task: success rate, tool-call accuracy, steps, tokens and minutes
  per task, in the nightly run and the agents chart in the web app.
- Learning guide 15, "Agentic AI for testers"; about 25 interview questions under a new quiz topic;
  rows in `testing-types.md` and `features.md`; `docs/architecture` updated; ADR 0021 for the agent
  runtime patterns.
- Phase 11 closed in `STATUS.md`.

Gate: every pipeline green on the closing commit, with the A3 and A4 gates met.

## Tools

| Need                  | Choice                                                            | Licence                                |
| --------------------- | ----------------------------------------------------------------- | -------------------------------------- |
| Agent runtime         | The existing runtime on the AI SDK (ADR 0014)                     | Apache-2.0                             |
| Models                | Ollama on the laptop; the Fake and scripted models in CI          | MIT                                    |
| Schemas and contracts | zod, as everywhere else                                           | MIT                                    |
| Tracing               | OpenTelemetry, Tempo and Grafana, already in the stack            | Apache-2.0, AGPL-3.0 (run, not linked) |
| Gherkin               | `@cucumber/gherkin` (A4)                                          | MIT                                    |
| Excel                 | `exceljs` (A4), not SheetJS, whose current builds are off npm     | MIT                                    |
| PDF and DOCX loaders  | `pdfjs-dist` and `mammoth` (A5)                                   | Apache-2.0, BSD-2-Clause               |
| Reranker              | `@huggingface/transformers` with `bge-reranker-base` (A5, opt-in) | Apache-2.0, MIT                        |
| Comparison            | `@langchain/langgraph` in one example package only (A6)           | MIT                                    |

## CI

| Check                                         | Where                                                          |
| --------------------------------------------- | -------------------------------------------------------------- |
| Unit, contract and snapshot tests             | Every push, GitHub Actions and Jenkins                         |
| Guardrail fixtures (PII, injection)           | Every push                                                     |
| Checkpoint and resume, hand-off contracts     | Every push, scripted models                                    |
| Orchestrated run with the stub model          | Every push (`ci.yml`), web app end to end                      |
| Trace in Tempo                                | `pnpm stack:test`, the Kubernetes workflow                     |
| New agents' evals, test-case evals, RAG evals | Jenkins agents nightly and Azure DevOps nightly, on the laptop |
| Mutation and coverage                         | The existing workflows, new files included                     |

## Open questions for you

1. **The roadmap's Phase 10.** Its Gen AI features and AI evaluation work (below) was skipped when RAG
   took the number 10. Build it as the next phase after this one, or fold it into Phase 11? Until you
   say, it waits for its own phase.
2. **Approval in A4.** The roadmap says approval opens a pull request; Phase 5 chose local branches
   and patches with no token in the agents. The plan keeps local branches and patches. Change it?
3. **Hosted models.** Still unanswered from Phase 10. The plan stays local only; the
   OpenAI-compatible switch that exists is left as it is.

## Carried over from the roadmap's Phase 10

Not in Phase 11 unless you say so: requirement analysis beyond the story parser (test cases from a
story), an SQL validation generator, a Jira story generator, a pull request review agent in GitHub
Actions, risk prediction, hallucination checks for every agent, prompt regression in the nightly eval,
a token and cost dashboard, `aiqa agents compare-models`, a faster judge (thinking off), agent quality
trends in the web app, the Playwright healer comparison and benchmark figures in the KPI dashboard.
