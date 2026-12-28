# Architecture: AI, agents and self-healing

How the AI layer decides, how a lost element is healed or refused, and how the agents talk to each
other and to people. The one rule under all of it: nothing a model returns is used until something
that is not a model has checked it.

The decisions behind it are [ADR 0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md) (one-job
agents, rules first) and [ADR 0021](../adr/0021-agent-runtime-patterns.md) (workflows, checkpoints,
hand-offs, the supervisor and the critic). Learning guide
[15](../learning/15-agentic-ai-for-testers.md) explains how to test them.

## AI flow: rules first, the model second, a check always

```mermaid
flowchart LR
  IN[A question: a failure, a page, a run] --> RULES[Rules decide what they can]
  RULES -- decided --> OUT[Answer, with source: rules]
  RULES -- open --> M{A model set?}
  M -- no --> FB[Fallback: rules or a template]
  M -- yes --> CALL[Model call: own tools only, a few calls at most]
  CALL --> V[Check the answer: schema, numbers in the input, names, selectors on the page]
  V -- passes --> OUT2[Answer, with source: model]
  V -- fails --> FB
  FB --> OUT3[Answer, with source: rules and why the model was not used]
  OUT & OUT2 & OUT3 --> LOG[Run log: input, tools, time, tokens, source]
```

Every agent follows this shape ([ADR 0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md)). Each
is measured nightly on labelled cases, and its writing is scored by a judge model that must first
tell a good sample from a poor one.

## Reflection: a critic and one retry

`reflect()` (`packages/ai-agents/src/reflect.ts`) wraps an agent's answer in a critic pass. The judge
scores the answer against the agent's rubric; if any criterion is under the gate (4 of 5 by
default), the agent is asked once more with the critic's reasons and its first answer, and the
answer the critic scores higher is kept. There is never a second retry. With no critic model, or a
verdict that cannot be read, the first answer stands: reflection can improve an answer, never block
one.

## Self-healing flow

```mermaid
flowchart TB
  L[Page object asks for an element] --> F{Found?}
  F -- yes --> FP[Save its fingerprint: role, name, text, attributes, position] --> USE[Use it]
  F -- no --> MODE{HEAL_MODE}
  MODE -- off --> FAIL[Fail as normal]
  MODE -- suggest or runtime --> HAS{Fingerprint stored?}
  HAS -- no --> FAIL
  HAS -- yes --> PROBE[Describe up to 400 elements on the page]
  PROBE --> STRAT[Four rule strategies propose candidates: test id, role and name, text, attributes]
  STRAT --> SCORE[Score each against the fingerprint]
  SCORE --> DEC{Best above HEAL_THRESHOLD and clearly ahead of the runner-up?}
  DEC -- ambiguous, with a tie-breaker --> TB[Model tie-breaker] --> DEC2{Unambiguous now?}
  DEC2 -- no --> REFUSE
  DEC2 -- yes --> HEALED
  DEC -- no --> REFUSE[Refuse: report the top candidates]
  DEC -- yes --> HEALED[Healed]
  HEALED & REFUSE --> AUDIT[Audit event and a heal report attached to the test]
  HEALED --> RT{runtime mode?}
  RT -- yes --> CONT[The test continues with the healed element]
  RT -- no --> ERR[The test fails with the suggested fix]
  REFUSE --> ERR
  AUDIT --> REVIEW[aiqa agents heal-review: a patch a person accepts, on a local heal branch]
```

The engine never returns a guess: one clear winner or a refusal with what it saw. Code only changes
through a patch a person accepts; no agent pushes or merges.

## Supervisor and sub-agents

`supervise()` (`packages/ai-agents/src/supervisor.ts`) lets one agent hand parts of a task to
others. Each sub-agent names the hand-off contract it accepts and the one it gives back
(`packages/ai-agents/src/handoffs.ts`); both are checked at the boundary, so bad
input is refused before the sub-agent runs and bad output is refused before the supervisor sees it.
Refusals and failures come back to the supervisor as results it can act on, not as exceptions. The
whole task shares one budget (8 hand-offs and 100,000 tokens by default), each sub-agent is told
what is left when it starts, and tokens spent on a refused answer still count.

## Agent communication

```mermaid
sequenceDiagram
  autonumber
  participant User as Person (CLI, web chat, MCP client)
  participant RT as Agent runtime
  participant Ag as Agent
  participant Tools as Tools (run history, heal audit, test data, axe, OpenAPI)
  participant Adm as Platform admin
  participant Log as Run log (.aiqa/agents)
  User->>RT: ask (triage the last run, plan this page, ...)
  RT->>Ag: start with its own tools and a tool budget
  Ag->>Tools: read what it needs
  Tools-->>Ag: data
  opt a tool that writes (quarantine a test)
    Ag->>RT: request
    RT->>Adm: approve or decline
    Adm-->>RT: decision
  end
  Ag-->>RT: answer and its source
  RT->>Log: input, tool calls, time, tokens, source
  RT-->>User: answer
```

The MCP server offers the same read-only tools to any MCP client, and the web app's chat calls them
in process ([ADR 0016](../adr/0016-chat-over-mcp-with-approval-and-a-stub-model.md)).

## Workflow runs: plans, checkpoints and resume

A task longer than one agent call (find the failing test, run it, triage it, open a fix) is a
**workflow run** (`packages/ai-agents/src/workflow`). It starts from a plan of typed steps; each step
names a handler (`run-specs`, `triage`) and its input, and a step that changes something outside the
run is marked `risky`.

- **One step at a time:** a step sees the results of the steps before it, by step id.
- **Checkpoint after every step:** the run's state is written to `.aiqa/runs/<id>/state.json`
  (beside the file, then renamed over it, so a crash mid-write leaves the last good state).
  `resumeWorkflow(id)` carries on from the first step without a result, and a damaged or hand-edited
  checkpoint is refused with the field that is wrong.
- **Re-plan on failure:** when a step fails, the replanner is asked for the steps still to run.
  Finished steps are kept and never run again; at most two re-plans, and 20 steps in all, by default.
- **Approval per risky step:** a person sees the step, why the planner wants it, and what the run has
  found so far (each result clipped to 500 characters). With nobody to ask, risky steps are declined
  and the run stops as `denied`.

```mermaid
flowchart LR
  P[Plan of steps] --> N{Next step without a result}
  N -- none left --> D[done]
  N --> R{risky?}
  R -- yes --> A{person agrees?}
  A -- no --> X[denied]
  A -- yes --> S[Run the step]
  R -- no --> S
  S -- ok --> C[Save checkpoint] --> N
  S -- failed --> Q{re-plan allowed?}
  Q -- yes --> C
  Q -- no --> F[failed]
```

On the command line, `aiqa agents workflow <plan.json>` runs a plan from a file, and `--resume <id>`
carries on a run that was stopped (Ctrl+C, a crash, a closed laptop) from its first unfinished step.
`--list` shows the saved runs. The command knows three step kinds, all read-only: `parse-story`
(`{ "story": "..." }`), `triage` (`{ "suite": "ui" }`) and `diagnose-flaky` (`{ "limit": 5 }`); a plan
naming any other kind is refused before anything runs. `packages/cli/workflows/release-check.json` is
a sample with all three:

```bash
npx pnpm aiqa agents workflow packages/cli/workflows/release-check.json --id release-check
npx pnpm aiqa agents workflow --resume release-check   # after a stop: runs only what is left
npx pnpm aiqa agents workflow --list
```

The sprint's gate is the first test in `packages/ai-agents/tests/workflow.test.ts`: a three-step run
stopped after step two resumes from its checkpoint and ends with the same results as a run that was
never stopped, running only the third step again.

## Orchestrated runs: one story to a release note

`pnpm aiqa orchestrate --story <file>` (Phase 11, Sprint A3) takes one user story through nine steps
in a single workflow run (`packages/ai-agents/src/orchestrate`). Each step is an agent that already
exists, joined by the checked hand-offs above:

| Step          | What it does                                                                       | Writes                     |
| ------------- | ---------------------------------------------------------------------------------- | -------------------------- |
| `requirement` | Reads the story: conditions, gaps with one question each, and what covers them     | `requirement.md`           |
| `plan`        | One scenario per condition with an outcome, by rules (no browser, no model)        | `plan.md`                  |
| `generate`    | A spec per scenario, kept only if it lints clean and passes N runs (needs a model) | specs in `tests/generated` |
| `execute`     | Runs the story's specs, the new ones first as the riskiest                         |                            |
| `triage`      | Decides each failure: product, test, flaky or environment                          |                            |
| `bug`         | A bug report for each product failure                                              | `bugs/<slug>.md`           |
| `heal`        | Locator fixes for failures the tests caused, as proposals only                     |                            |
| `report`      | The run summary, every number checked against the run                              | `report.md`                |
| `release`     | Six gates by rules, then the go or no-go note                                      | `release-note.md`          |

- **Approvals:** `generate` (writes spec files) and `execute` (starts browsers) are risky, so a person
  agrees on the terminal first, or up front with `--approve generate execute`. With no model,
  `generate` writes nothing and is not asked about. A declined step stops the run as `denied`.
- **Log and files:** everything a run writes stays in `.aiqa/runs/<id>/`: the checkpoint
  (`state.json`), one line per step in `steps.jsonl` (time, status, duration and what it found), and
  each step's Markdown. A step's output is read back through its schema, so a damaged checkpoint is
  refused by step name. `--resume <id>` carries on a run that was cut off; `--list` shows them all.
- **The gates:** story is clear (no open questions), every condition has a test planned, specs written
  for the story, tests pass, no product bugs, heals and undecided failures reviewed. The rules decide
  go or no-go; a model may only word the note.
- **AI optional:** with no model every step still runs: questions, plan, triage, bug reports, summary
  and note come from the rules, and the story is tested with the specs given by `--specs` or found by
  the search (RAG on).

```bash
npx pnpm aiqa orchestrate --story docs/examples/sort-products.feature \
  --specs packages/playwright-framework/tests/journeys/checkout.spec.ts --approve execute
npx pnpm aiqa orchestrate --list
```

`--file-bugs jira|azure` (Phase 12) files the bug step's reports in a tracker as well as writing
them; with `--send` the bug step becomes a risky step that asks for a yes like generate and execute.
See `packages/integrations/README.md`.

The sprint's gate is the first test in `packages/ai-agents/tests/orchestrate.test.ts`: the example
story goes through all nine steps with a fake runner, every step is logged in `steps.jsonl`, and the
release note is written.

## Test case to automation

`pnpm aiqa automate <file>` (Phase 11, Sprint A4) starts from a test case a tester already has, not a
story. Its first step reads the case and shows it back, so the person checks the reading before
anything is generated from it (`packages/ai-agents/src/testcase`):

| Format       | How it is read                                                                          |
| ------------ | --------------------------------------------------------------------------------------- |
| Manual steps | Headings in any style (Title, Preconditions, Steps, Expected result); numbered steps    |
| Gherkin      | One case per Scenario and per Examples row; Given before When are preconditions         |
| CSV, Excel   | Columns found by name (Test Case, Step, Data, Expected Result and their usual variants) |
| TestRail     | Its CSV export, with one step per row or all steps in one numbered cell                 |
| Xray         | Its CSV import file and its JSON export or import (`testInfo`)                          |

- **One shape:** each case becomes a checked test case: an id, a title, the page if one is named,
  preconditions, steps (action, data and what to expect after it), expected results for the whole
  case, tags and notes on what the reader could not place.
- **Expected results stay with their step:** "Click Add -> the badge shows 1", an "Expected:" line
  under a step, a Then after a When, a result numbered like its step, a "Verify that ..." step. Each
  one is to become at least one assertion, so the count is shown.
- **Kept:** the reading is saved in `.aiqa/automate/<id>/` as `testcase.json` and `testcase.md`. Rules only, so it works with AI switched off. Gherkin is read by the reader's own few
  dozen lines rather than `@cucumber/gherkin`, and Excel through `@aiqa/doc-compare`'s workbook reader,
  so no new package is added.

```bash
npx pnpm aiqa automate docs/examples/testcases/add-to-cart.md
npx pnpm aiqa automate docs/examples/testcases/testrail-login.csv --case C102
```

With `--generate`, each case is then mapped onto this repository and turned into a spec that has
passed every check that needs no browser:

- **Mapping, rules only:** the demo site comes from the page address the case names (or its name when
  there is no address), out of the target list in `@aiqa/shared`; a case for any other site stops
  here with the reason. The site's page objects and flows come from the fixtures file, with the
  members a spec may use, and the three specs that share the most words with the case are found. A
  site with no page objects yet gets its accessibility tree read live, for the locators.
- **Code writes the frame, the model writes the steps** (`testcase/steps.ts`, prompt `automate@2`):
  the imports, the site, one test, one `test.step('<n>. <action>')` per step and the sign-in follow
  from the test case, so code writes them. The model fills in what each step does, and one check for
  every expected result. The answer's schema has a field for each, so none can be left out.
- **A short prompt:** the model sees the members of the site's page objects as a list
  (`testcase/site-api.ts`), not whole files. For a site without page objects it sees the locators the
  specs already use and the page's accessibility tree. In nightly run 32 the files made the prompt
  longer than Ollama's window of 4,096 tokens, and Ollama silently cut its start, where the task was:
  0 of 20 cases were ready. `AGENT_CONTEXT_TOKENS` (default 8192) now sets the window.
- **Each step must do and check its own thing:** a step without its action goes back to the model. So
  does a check that misses an expected value, tests another step's text, or finds "the first product"
  by its name. Such specs pass their run and prove nothing.
- **The step-to-assertion map:** read back from the spec, it lists each step's expected results and
  the assertions inside that step. Expected results for the whole case belong to the last step.
- **Checks before any run:** the review rules (no fixed waits, no XPath, no secrets, no opt-out
  markers), demo sites only (every address and `targetName`), and a complete map; then lint and
  type-check. ESLint repairs what it can, and a member called on the wrong page object is corrected
  in code. A spec that still fails goes back to the model with the reasons, up to three tries.
- **Nothing lands in the suite yet:** the spec is written into `tests/generated/automate/` only while
  it is checked, then moved to `.aiqa/automate/<id>/spec.ts` (or `rejected.spec.ts`) with
  `mapping.md` and `assertion-map.md`. A person approves it later (below).
- **AI off:** with no model, the same mapping is kept and `draft.spec.ts` holds an outline, one step
  each with what to do and what to check, for a person to finish.

```bash
npx pnpm aiqa automate docs/examples/testcases/add-to-cart.md --generate
```

With `--run` as well, a spec that passed its checks runs in Chromium (`runAndFix` in
`testcase/run-fix.ts`, the runner in `packages/cli/src/commands/automate-run.ts`):

- **One test, a trace every try:** the spec goes into the framework only for the run, with retries off
  and `--trace=on`; the video and screenshot are kept when it fails. The evidence stays in
  `.aiqa/automate/<id>/runs/try-<n>/`.
- **Triage decides each failure:** a script problem (a locator that found nothing, or no clear signal)
  goes back to the generator with the error, the page as it was and what the trace says. The correction
  must pass the same checks before it runs. When a text matched two elements, code takes the locator
  that Playwright's error names. A timing problem runs once more unchanged. Three runs in all, then
  it stops and says why.
- **A product bug is not fixed away:** a spec that never passed gets one correction when an assertion
  on the application fails, because a new spec is the likelier culprit. The correction must still check
  every expected value. If it fails that way again, the loop stops and the bug agent writes its
  report into the case's folder.
- **A broken site or machine stops it:** a network error, or a setup step that failed before the
  spec's own test (the health check, the sign-in, a missing browser), changes nothing.
- **What is kept:** `run-fix.md` and `run-fix.json`, one row per try with the error, Triage's label,
  what came next and the evidence; `spec.ts` and the map are rewritten when a fix passed.

```bash
npx pnpm aiqa automate docs/examples/testcases/add-to-cart.md --generate --run
```

With `--browsers all` (or `firefox,webkit`), a spec that passed in Chromium is run once more in Firefox
and in WebKit (`testcase/browsers.ts`, the runs in `packages/cli/src/commands/automate-run.ts`). These
runs fix nothing: each browser's result and its trace go into the evidence pack, and a failure in
either keeps the spec from being approved, with that browser's error as the reason.

After that, every spec that passed its checks is reviewed and an evidence pack is written
(`testcase/evidence.ts`, the writing and approval in `packages/cli/src/commands/automate-approve.ts`):

- **Review:** the review agent checks the spec against CONTRIBUTING's standards, the rules the
  `playwright-spec-review` skill starts from, then the model's judgement calls when a model is set.
- **Score:** four criteria, each 1 to 5: coverage of the expected results, locator quality,
  readability and independence. The rules score them from exact facts (the step-to-assertion map and
  the review findings), so there is a score with AI off; with a model, the judge scores the same
  criteria and its mean is the one shown. A spec needs 4 or more and no must-fix finding.
- **Evidence pack:** `evidence.md` holds the verdict, the test case, the step-to-assertion map, each
  run with its trace and video, the scores with their reasons, the findings and the diff;
  `evidence.json` is the record approval reads and `spec.patch` the spec as a new file.
- **Ready to approve** only when the run passed, every expected result has an assertion and the
  review passes. A spec that was not run, or that found a product bug, is not offered.
- **Measured nightly:** `aiqa agents eval automate` takes 20 labelled test cases (SauceDemo, TodoMVC
  and Restful-Booker, in every format the reader takes; `evals/automate-cases.ts`) through this whole
  pipeline with a run in Chromium, and records the first-time pass rate, success within three runs,
  the review score, and minutes and tokens per case (`evals/automate.ts`). Its gate is 15 of the 20
  ready to approve with no hand edits. The judge is first calibrated on a good and a poor spec for
  one of the cases, and its scores count only if it passes the good one and fails the poor one. CI
  checks offline that every case reads as its label says and maps to its labelled site.
- **Approval is a person's command:** `aiqa automate-approve <id>` writes `approved.patch` and
  `approved.md` (the pull-request text), then commits the spec alone on a new local `automate/<id>`
  branch. It refuses a spec edited by hand after its review, and a file already at the spec's place.
  Pushing and the pull request stay with the person; `--patch-only` writes no branch.
- **Or approval opens the pull request (Phase 12, off by default):** `--pr` pushes the branch to
  `origin` and opens a pull request on github.com with the evidence pack as its body, using
  `GITHUB_TOKEN` (`@aiqa/integrations`' `GitHubPulls`). Without `--send` it is a dry run: it makes no
  branch, pushes nothing and prints the push and the request, the token masked. `--base` names the
  branch it goes into (main).

```bash
npx pnpm aiqa automate-approve SD-101
npx pnpm aiqa automate-approve SD-101 --pr          # what --send would push and open
npx pnpm aiqa automate-approve SD-101 --pr --send   # push automate/sd-101 and open the pull request
```

In the web app, **Automate a test case** (`/automate`) is the paste box for people who would rather not
start from a file: the server reads the paste with the same reader and shows each case back, then the
page offers the paste as a file for `.aiqa/testcases/` and the `aiqa automate … --generate --run`
command to run on it. The page writes nothing, so generating, running and approving stay on the
person's machine (`apps/web/src/lib/automate.ts`).

In an assistant, the `/testcase-to-automation` prompt (`ai-kit/prompts/testcase-to-automation.prompt.md`,
in Copilot, Claude Code and Codex) drives the same pipeline: it saves a pasted case under
`.aiqa/testcases/`, reads it back for the person to confirm, runs `aiqa automate --generate --run`,
reports the evidence pack's verdict and score, and offers `aiqa automate-approve` only on their yes.
It never writes the spec freehand.

**Whole-task evals.** `aiqa agents eval tasks` measures a job from start to end rather than one
agent's label: twelve labelled failures go through Triage with its tools and, for a product failure,
the bug agent (`packages/ai-agents/src/evals/tasks.ts`). Each task records whether it ended right
(the right verdict, and a bug report at the right severity exactly when one is due), its tool-call
accuracy, and its model steps, tokens and minutes. The nightly records them, and the web app's
agents page charts the success rate, tool-call accuracy, steps and minutes per task.
