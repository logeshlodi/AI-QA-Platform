# Phase 12 plan: integrations, delivery and enterprise features

Date: 17 Dec 2026. Status: in progress. I0 and I1 are on `main` (18 Dec): the Jira and Azure Boards adapters, TestRail, Xray and Zephyr Scale results, the Bug agent filing its reports, and story ids as input. I1's laptop gate needs your Jira and Azure Boards accounts. I2 is in progress: the Jira, Confluence and Wiki loaders (`aiqa rag sync`) and the requirements memory (`aiqa jira pull`, `clear`, `check` and the opt-in hook) are built, and so are `aiqa jira login` and `logout` (the token in the OS secret store, through `@napi-rs/keyring`). I2's laptop gate needs your Jira site. I3 is in progress: `aiqa notify` sends a run's summary to Slack, Teams and e-mail.

Phase 11 made the agents work together, but everything they make stays on this machine: a bug report
is a Markdown file, a test case arrives as a pasted file, a failed nightly is seen only by whoever
opens Jenkins, and the framework can be used only from inside this repository. Phase 12 connects the
platform to the tools a team already uses (Jira, Azure Boards, Confluence, Slack, Teams, email) and
delivers it the way a team would take it up (signed images, versioned packages, a set-up wizard, an
editor extension, one dashboard for several projects).

## Where this phase comes from

The enhancement roadmap (30 Nov 2026) calls its Phase 12 "Integrations, delivery and enterprise
features" (6 to 7 days, v4.0). On your word of 17 Dec, everything the roadmap's Phases 9 to 11 asked
for that is not built yet is added to it, so nothing is left behind: three items Phase 11 sent here
([agentic-plan.md](agentic-plan.md)), the roadmap's Phase 10 that was never built, one Phase 9 check
and five Phase 11 pieces. The roadmap's Phase 12 items come first:

| Item                                                                              | Source                      | Sprint |
| --------------------------------------------------------------------------------- | --------------------------- | ------ |
| One test-management adapter: Jira and Azure Boards live; TestRail, Xray, Zephyr   | Roadmap [B: Integrations]   | I1     |
| Filing the bug agent's reports in a tracker                                       | agentic-plan.md, Sprint A2  | I1     |
| Jira story ids for `aiqa automate` and `aiqa orchestrate`                         | agentic-plan.md, Sprint A4  | I1     |
| Loaders for Jira, Confluence and GitHub Wiki in the knowledge index               | agentic-plan.md, the table  | I2     |
| Jira requirements memory: token in the OS secret store, pull, pre-commit hook     | Roadmap [D: Part 17 Jira]   | I2     |
| Notifications: Slack, Microsoft Teams and email, on failure and nightly           | Roadmap [B: CI/CD]          | I3     |
| Release readiness page and `aiqa release check` (exit 1 on red)                   | Roadmap [A11]               | I3     |
| Docker images on GitHub Container Registry, signed, with the SBOM                 | Roadmap [B: CI/CD]          | I4     |
| Framework packages on GitHub Packages with semantic versions; a consumer repo     | Roadmap [Expert]            | I4     |
| A GitLab CI pipeline, run once on gitlab.com                                      | Roadmap [B: CI/CD]          | I4     |
| Preview environments: a namespace per pull request, suites run in it, torn down   | Roadmap [Expert]            | I4     |
| Several projects: a key in run history, the web app and the CLI; analytics across | Roadmap [B: Roadmap v4]     | I5     |
| Interactive wizard: `aiqa init`                                                   | Roadmap [B: Dev experience] | I5     |
| VS Code extension: run, triage and heal from the editor through the MCP server    | Roadmap [B: Dev experience] | I5     |

### Carried in from the roadmap's Phases 9 to 11

Each roadmap line from Phases 9 to 11 was checked against the code on `main` (17 Dec). These are
the ones not built, or built only in part:

| Item (what is missing today)                                                         | Roadmap phase | Sprint |
| ------------------------------------------------------------------------------------ | ------------- | ------ |
| Notification emails compared with a baseline, like the PDF report and exports are    | 9             | I3     |
| Test cases from a story (the requirement agent writes conditions, not test cases)    | 10            | I6     |
| SQL validation generator: queries that check what a test wrote to Postgres           | 10            | I6     |
| Jira story generator: a bug or gap written as a story with acceptance criteria       | 10            | I6     |
| Pull request review agent in GitHub Actions (`agents review` exists, no workflow)    | 10            | I6     |
| Hosted providers: OpenAI, Azure OpenAI, Anthropic, Gemini (only Ollama and the       | 10            | I6     |
| OpenAI-compatible switch exist), with cost per call; keys optional                   |               |        |
| Hallucination checks for every agent (today only the reporter and requirement agent) | 10            | I7     |
| Prompt regression: the nightly eval compared with the last prompt version            | 10            | I7     |
| Token and cost dashboard (tokens are recorded per task; no dashboard, no cost)       | 10            | I7     |
| `aiqa agents compare-models`: the evals on two models side by side                   | 10            | I7     |
| Faster judge measured: thinking off, under 20 minutes, calibration re-checked        | 10            | I7     |
| Agent quality trends: judged score per agent per night (task trends exist)           | 10            | I7     |
| Playwright healer comparison (their side of the healing task not run)                | 10            | I7     |
| Benchmark figures in the KPI page: healing success, triage time, flaky reduction     | 10            | I7     |
| Every agent exposed as an MCP tool (10 tools today, mostly read-only)                | 11            | I8     |
| `aiqa automate` runs the other browsers once Chromium is green (Chromium only today) | 11            | I8     |
| The web app shows each automate request moving through the steps live                | 11            | I8     |
| Approval opens a branch and a pull request (today a local branch and patch)          | 11            | I8     |
| `aiqa rag ingest` and `aiqa rag query` as the roadmap names them (today index, ask)  | 11            | I8     |

Every row above is built (Sprints I3 and I6 to I8; the pull requests are listed in
[STATUS.md](STATUS.md)) except the notification e-mail baseline, which was merged into an I3 branch
and not into `main`; what is left of the others is a laptop run, not code.

Already built and not repeated: from Phase 10, the story parser, prompt versioning, the prompt
library, the guardrails and the thinking-off switch (Sprint A0), and risk prediction (`aiqa select`
already scores each spec by how the change reaches it, its failure rate and its flakiness, and runs
the riskiest first); from Phase 9, the token matrix and
the PDF report and export baselines. The roadmap doc's Phase 11 ticks are out of date: the rest of
its Phase 11 is on `main` and waits only for the laptop runs below. The PDF books in Phase 9's
baseline line do not exist yet; their baseline test comes with the learning track that makes them.

The roadmap's gate is kept as the phase's gate: **one bug filed in Jira from a failing run, one Slack
message, one image on GHCR**, with every pipeline green on the closing commit.

Sprints I6 and I7 add to that gate: the PR review agent comments on a real pull
request, prompt regression fails the nightly on a planted drop, and the token and cost dashboard
shows a night of runs.

## Rules this phase keeps

- **One phase at a time, nothing breaks.** Each piece is one pull request based on `main` (never on
  another pull request's branch), merged by you, green in GitHub Actions before the next piece that
  depends on it.
- **Phase 11's laptop runs stay valid.** Phase 11 is closed only when its laptop gates pass (the
  table below). So nothing here changes an agent's prompt, its rules path, the automate pipeline or
  `rag-engine`'s defaults. Tracker filing, Jira ids and the new loaders are added beside what exists,
  off until you turn them on.
- **Nothing writes outside the repository without a person.** Every adapter starts in dry-run: it
  prints the request it would send. Filing a bug, posting a message or creating an issue needs
  `--send` (or the approval step in an orchestrated run), as ADR 0014 already asks for writes.
- **Only hosts you configure.** Each integration reads its base URL from the environment; a call to
  any other host fails before it is sent. Tokens come from environment variables or the OS secret
  store, are masked in every log by the A0 guardrails, and never reach a model.
- **What comes back is data.** Story text, Confluence pages and issue comments go through the A0
  injection check and are passed to the agents as quoted data, never as instructions.
- **Open source and free tiers only.** Jira, Confluence and Slack on free plans; Azure Boards in the
  Azure DevOps organisation you already use; GHCR, GitHub Packages and gitlab.com free. Every new npm
  package is named in its pull request with its licence and checked by `pnpm security:licences`.
- **CI never calls a real service.** Every adapter is tested in CI against recorded responses (a
  local mock server replaying them). The real calls are proved once, by you, on the laptop or in a
  workflow you start by hand.

## What is still open from Phase 11

The repository's rule is that a phase starts when the one before it is green in every pipeline.
Phase 11's code is all on `main` and green in GitHub Actions; what is left needs the laptop's model and
stack. As Phase 11 did beside Phase 10, this plan proposes to start Phase 12 beside these runs,
touching none of what they measure. Phase 12 closes only after Phase 11 does.

| Phase 11 gate still open                                                              | Who runs it        |
| ------------------------------------------------------------------------------------- | ------------------ |
| A1: a workflow run's trace in Tempo through `pnpm stack:test`                         | You, on the laptop |
| A2: `pnpm aiqa agents eval` and `judge` with Ollama for the four new agents           | You, on the laptop |
| A3: `pnpm aiqa orchestrate --story docs/examples/sort-products.feature`, real browser | You, on the laptop |
| A4: `pnpm aiqa agents eval automate --record`, 15 of the 20 ready with no hand edits  | You, on the laptop |
| A5: the reranker on the real model (`rag eval --rerank model`)                        | You, on the laptop |
| A6: `pnpm agents:compare --model`, then Phase 11 closed in `STATUS.md`                | You, then a PR     |
| PR #130 (the agents nightly starts Ollama itself) merged, which helps the runs above  | You                |

What in Phase 12 leans on those runs:

- **I1's bug filing** files what the Bug agent writes. It works on the rules path today; the A2
  model eval only says how good the wording is.
- **I1's Jira ids** feed the A4 reader. A4's 15-of-20 gate measures generation, which I1 does not
  touch, so the two can run in either order.
- **I3's release check** uses the Release agent's rules path, not its model, so it does not wait on
  A2's eval.
- **I7's evaluation work** reads the same eval results the A2 and A6 runs write. The faster judge
  and prompt regression come in switched off, so the A2 and A6 numbers are measured with today's
  judge; the faster judge becomes the default only after its calibration is re-checked on the
  laptop, once Phase 11 is closed.
- **I8's other browsers and pull request approval** are added beside A4's Chromium-first pipeline,
  off by default, so A4's 15-of-20 gate is measured on the pipeline as it is.
- **I9 (closing Phase 12)** waits for Phase 11 to be closed first.

## Sprints

Each sprint lists what it delivers, one pull request per bullet unless it says otherwise, and the
gate that closes it. Days are working days; the roadmap's 6 to 7 grows to about 17 to 20 with what
was carried in. I0 to I5 are the integrations; I6 to I8 are the carried-in work and can go before,
between or after them once I0 is merged.

### I0. Foundations (1 day)

- **A new package, `packages/integrations`,** with one interface for every tracker
  (`TrackerAdapter`: read a story, create a bug with attachments, link it to a story, add a comment,
  look up an issue's state), each input and answer checked with zod.
- **Settings and secrets:** one zod schema for every integration's environment variables, added to
  `shared/env.ts` and `.env.example` with fake values; a host allow-list built from them.
- **Recorded responses:** a small replay server (the same idea as the WireMock stubs in the stack)
  and a folder of recorded answers per service, so every adapter has offline tests. Recordings are
  made from each vendor's published API examples, never from a real account.
- **Dry-run by default,** with the request printed (token masked) when `--send` is missing.

Gate: the interface, the replay server and the dry-run path are green in CI; a request to a host that
is not configured is refused in a unit test.

### I1. Trackers (2 to 3 days)

- **Jira Cloud adapter** (REST API v3): stories and bugs, attachments (trace, screenshots, logs from
  the Bug agent's evidence), links, comments; Atlassian Document Format turned to plain text and back.
- **Azure Boards adapter** (work items REST API): User Story and Bug work items, attachments, links.
- **TestRail, Xray and Zephyr adapters,** tested against recorded responses only, unless you have
  accounts: push run results to a test run, read test cases (A4 already reads their exports).
- **Bug agent files its report:** `aiqa agents bug --file jira|azure [--send]` turns the Markdown
  report into an issue with its evidence attached, and records the issue key beside the report. The
  orchestrated run's bug step gets the same option, asked for approval like the other writing steps.
  The agent's prompt and rules do not change.
- **Jira story ids as input:** `aiqa automate JIRA-123` and `aiqa orchestrate --story JIRA-123` fetch
  the story (and a test case attached to it) through the adapter and hand it to the existing readers.

Gate: in CI, every adapter passes its recorded-response tests; on the laptop, **one bug filed in your
free Jira site from a failing run**, with its trace attached, and one in Azure Boards.

### I2. Requirements and knowledge from the trackers (2 days)

- **Knowledge index loaders** for Jira issues (`jira` source), Confluence pages (`confluence`,
  storage format to Markdown with the A5 HTML converter) and the repository's GitHub Wiki (`wiki`,
  read from a clone of the wiki's git repository). Each is untrusted, behind the source allow-list,
  incremental (only what changed since the last index), and off unless its source is named.
- **Jira requirements memory** (the roadmap's [D: Part 17]):
  - `aiqa jira login` stores your Jira token in the OS secret store (Windows Credential Manager on the
    laptop), never in a file; `aiqa jira logout` removes it.
  - `aiqa jira pull --sprint <id> | --epic <key>` writes the stories to
    `memories/requirements/<key>.json`, with their acceptance criteria parsed by the A0 story parser.
  - A pre-commit hook (installed with `aiqa jira hook install`, removed with `uninstall`) checks the
    staged changes against the pulled stories' acceptance criteria, following the
    `requirements-checker` skill's steps with rules only (no model), and prints which criteria the
    change touches and which have no test. It warns; it never blocks a commit.
  - `aiqa jira clear` empties the memory.

Gate: `pnpm rag:eval` drops on no measure with the new sources off (the Phase 10 and A5 rule); on the
laptop, a sprint pulled from your Jira site and the hook's report on one real commit.

### I3. Notifications and release readiness (1 to 2 days)

- **Notifiers** in `packages/integrations/src/notify/`: Slack and Microsoft Teams through incoming
  webhooks, email through SMTP (nodemailer and the stack's Mailpit, as the web app's export mail
  already does). One message shape: what ran, what failed (top five, with links to the report), and
  what changed since the last run.
- **Wired into the three CI systems:** on failure in GitHub Actions' `ci.yml`, and a nightly summary
  from the Jenkins agents nightly and the Azure DevOps nightly. Each sends only when its webhook or SMTP
  secret is set, so forks and pull requests stay silent.
- **`aiqa release check`:** reads every gate's latest result (suites, quarantine, load SLOs, the UX
  scorecard, mutation score, agent quality), prints the Release agent's go or no-go note, and exits 1
  on any red. Rules only; no model.
- **A release readiness page** in the web app (`/release`) with the same result, gate by gate, with
  links to the evidence.

- **The notification email compared with a baseline** (Phase 9's last doc-compare line): the email
  test reads the message from Mailpit and checks it against a stored baseline, as the PDF report and
  the exports already are.

Gate: **one Slack message** from a real failing run (and an email in Mailpit in CI, matching its
baseline); `aiqa release check` exits 1 on a planted red gate in a unit test and 0 on `main`.

### I4. Delivery (2 days)

- **Images on GitHub Container Registry:** `release.yml` builds the order service and web app images,
  pushes them to `ghcr.io/logeshlodi/...` on a version tag, signs them with cosign (keyless, through
  GitHub's OIDC token, no key to keep) and attaches the SBOM it already makes as an attestation.
  `docs/setup` shows how to check a signature.
- **Packages on GitHub Packages:** the framework packages that another team would use
  (`playwright-framework`, `api-framework`, `expect`, `shared`, `reporting-engine`) published under
  `@logeshlodi/` with the versions Changesets already keeps. A sample consumer repository installs
  them and runs one UI and one API test; its CI proves the published packages work outside this
  monorepo.
- **GitLab CI:** a `.gitlab-ci.yml` that runs lint, type-check, unit tests and the API smoke suite,
  run once on gitlab.com, with the lessons in `ci-lessons.md`.
- **Preview environments:** on each pull request that changes the services, the Kubernetes workflow
  deploys the stack into a namespace named for the pull request on its kind cluster, runs the smoke
  and API suites against it, and deletes it at the end. The same script on the laptop's cluster keeps
  the namespace until the pull request is merged or closed (`branch-cleanup.yml` removes it).

Gate: **one signed image on GHCR** that `cosign verify` accepts; the consumer repository green
against published packages; one green GitLab pipeline; one pull request's preview namespace created,
tested and removed.

### I5. Developer experience (2 days)

- **Several projects:** run history, the web app and the CLI gain a project key, stored as `product`
  (Playwright already uses "project" for a browser). `--product` on the CLI, a product picker in the
  web app, and an analytics page across products: pass rate, failure categories, healing and triage
  figures side by side. Runs recorded before this have the product `ai-qa-platform`.
- **`aiqa init`:** asks the project type (web, API, mobile, mixed), the targets, the CI system and
  whether to turn on the agents, then scaffolds with the existing `aiqa new project` templates. It
  takes every answer as a flag too, so CI can test it without a terminal.
- **VS Code extension** (`apps/vscode-extension`): commands to run the spec under the cursor, triage
  the last failure and propose a heal, all through the existing MCP server, with the same approvals
  as the chat. Packaged as a `.vsix` in CI; publishing to the Marketplace is not part of the plan
  (see the questions).

Gate: two products side by side in the web app with seeded runs (end-to-end test in CI);
`aiqa init` scaffolds a project that passes its own smoke test in CI; the extension's integration
tests pass in CI with VS Code's test runner, and you try it once on the laptop.

### I6. Gen AI features carried from the roadmap's Phase 10 (3 days)

- **Test cases from a story:** `aiqa agents testcases <story>` turns a story (the A0 parser's output)
  into structured test cases (preconditions, steps, data, expected results), the same shape
  `aiqa automate` reads, so a story can go straight to the planner and generator. Rules first: one
  case per acceptance criterion and per condition the requirement agent lists; the model only words
  them.
- **SQL validation generator:** `aiqa agents sql <spec>` reads what a data test writes and proposes
  `SELECT` queries that check it in Postgres; the queries run in the data suites. Read-only by rule:
  anything but a single `SELECT` is refused before it reaches the database.
- **Jira story generator:** a bug report or a coverage gap written as a story with acceptance
  criteria, in the Gherkin the story parser reads back. Written as Markdown; with I1 merged it can be
  filed in Jira with `--send`.
- **Pull request review agent in GitHub Actions:** a `pr-review.yml` workflow runs the existing
  `aiqa agents review --base origin/main --markdown` on the pull request's diff (rules only in CI, no
  model) and keeps one comment on the pull request up to date. Pull requests from forks get no
  comment, since they have no write token.
- **Hosted providers behind the existing switch:** OpenAI, Azure OpenAI, Anthropic and Gemini, with
  structured output, streaming, retries, timeouts and the cost of each call. Ollama stays the default;
  each provider is used only when its key is set, every call goes through the A0 guardrails (PII
  masked, budgets), and CI tests them against recorded responses only.

Gate: the PR review agent comments on a real pull request in this repository; test cases from
`docs/examples/sort-products.feature` match a labelled set; the SQL check catches a planted wrong
write; a hosted call works with your key if you choose to set one.

### I7. AI evaluation carried from the roadmap's Phase 10 (3 days)

- **Hallucination checks for every agent:** the reporter's check (numbers not in the input),
  generalised to names, numbers and selectors, run on every agent's output before it is used, with
  the count in each eval.
- **Prompt regression:** the nightly eval compares each prompt's scores with its last version's
  (prompt ids and versions are already recorded) and fails on a drop beyond the gate. Off until
  Phase 11 is closed, then on in the agents nightly.
- **Token and cost dashboard:** tokens per agent per night on the agents page, and what the same runs
  would cost on each hosted model, from a price list kept in the repository with its date.
- **`aiqa agents compare-models <a> <b>`:** the agent evals on two models side by side, in one
  Markdown report.
- **Faster judge measured:** the judge with thinking off and a shorter prompt behind `--fast`, timed
  (the goal is under 20 minutes) and checked against the labelled calibration set; the generator's
  thinking-off run on `qwen3:8b` and the sign-in fix re-checked. Laptop runs.
- **Agent quality trends:** the judged score per agent per night on the agents page, with the gate
  line; a drop of more than 0.5 marks the Jenkins and Azure DevOps builds unstable.
- **Playwright healer comparison completed:** a prepared script for you to run their healer in
  Claude Code on the same broken page object; `docs/agents-vs-playwright.md` gets its last row.
- **Benchmark figures in the KPI page:** healing success rate, average triage time and flaky
  reduction since quarantine.

Gate: prompt regression fails the nightly on a planted drop and passes without it; the cost
dashboard and the per-agent trend show a night of runs; the healer row is filled in.

### I8. Phase 11 pieces still missing (2 days)

- **Every agent as an MCP tool:** the planner, generator, healer, reviewer, requirement, bug, release
  and automate agents join the 10 tools the MCP server has. Tools that write (a spec, a patch, a
  filed bug) return a dry run unless the caller passes the approval, as the CLI does.
- **Other browsers once green:** `aiqa automate --run --browsers all` runs Firefox and WebKit after
  the Chromium run passes, and the evidence pack shows each.
- **Live progress in the web app:** the automate page and the workflow page update step by step
  while a request runs (server-sent events from the run log the workflow already writes).
- **Approval opens a pull request:** `aiqa automate-approve --pr` pushes the branch and opens a pull
  request with the evidence pack as its body, using `GITHUB_TOKEN`. The local branch and patch stay
  the default; this is Phase 11's second open question, and it waits for your answer.
- **`aiqa rag ingest` and `aiqa rag query`** as names for the existing `index` and `ask`, so the
  roadmap's commands work.

Gate: the MCP inspector lists and runs every agent; one automate request passes in all three
browsers; the web page shows a run's steps as they happen.

### I9. Proof and learning (1 to 2 days)

- Learning guide 16, "Integrations and delivery for testers"; about 25 interview questions under a new
  `integrations` quiz topic; rows in `testing-types.md` and `features.md`; `docs/architecture`
  updated with an integrations page and diagram.
- Guide 13, "Testing AI features", extended with the I6 and I7 work, with quiz questions under the
  existing AI topics.
- ADR 0022: one adapter interface, dry-run first, hosts from settings, recorded responses in CI.
  ADR 0023: hosted providers behind the switch, keys optional, cost per call.
- The roadmap doc's Phase 10, 11 and 12 tasks ticked to match the code.
- Phase 12 closed in `STATUS.md`, after Phase 11 is closed.

Gate (the roadmap's): one bug filed in Jira from a failing run, one Slack message, one image on GHCR,
the PR review comment and a prompt-regression failure on a planted drop, and every pipeline green on
the closing commit.

## Pull requests

About 38, each based on `main`. The order inside a sprint is the order below; sprints I3 to I8 do
not depend on I1 or I2 and can go in any order once I0 is merged (I6's Jira filing and I7's cost
figures use I1 and I6 when they are there).

| Sprint | Pull requests                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------- |
| —      | This plan (docs only)                                                                           |
| I0     | 1. `packages/integrations`: interface, settings, replay server, dry-run                         |
| I1     | 2. Jira adapter · 3. Azure Boards adapter · 4. TestRail, Xray, Zephyr · 5. bug filing · 6. ids  |
| I2     | 7. Jira, Confluence and Wiki loaders · 8. Jira requirements memory and hook                     |
| I3     | 9. notifiers · 10. wired into the three CI systems · 11. `aiqa release check` and `/release`    |
| I4     | 12. GHCR images, signed · 13. GitHub Packages and the consumer repo · 14. GitLab · 15. previews |
| I5     | 16. several products · 17. `aiqa init` · 18. VS Code extension                                  |
| I6     | 19. test cases from a story · 20. SQL check · 21. Jira story · 22. PR review · 23. providers    |
| I7     | 24. hallucination checks · 25. prompt regression · 26. cost dashboard · 27. compare-models      |
|        | · 28. faster judge · 29. quality trends · 30. healer comparison · 31. KPI benchmarks            |
| I8     | 32. agents as MCP tools · 33. other browsers · 34. live progress · 35. `--pr` · 36. rag names   |
| I9     | 37. guides, quiz, ADRs, architecture · 38. Phase 12 closed in `STATUS.md`                       |

## What you need to set up

Nothing here costs money unless you choose to set a hosted model key in I6. Each item is needed only for the sprint named; everything else runs with
recorded responses.

| Sprint | What                                                                                                 | Stored as                                        |
| ------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| I1, I2 | A free Jira Cloud site (Confluence comes with it) and an API token                                   | `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`  |
| I1     | A personal access token for your Azure DevOps organisation with Work Items read and write            | `AZURE_BOARDS_URL`, `AZURE_BOARDS_TOKEN`         |
| I2     | The repository's GitHub Wiki turned on, with at least one page                                       | Repository setting                               |
| I3     | A free Slack workspace with an incoming webhook                                                      | `SLACK_WEBHOOK_URL` in GitHub, Jenkins and Azure |
| I3     | A Teams webhook only if you have a Microsoft 365 work account; otherwise recorded responses only     | `TEAMS_WEBHOOK_URL`                              |
| I4     | GHCR and GitHub Packages need no new secret (the workflow's own token, with `packages: write`)       | Workflow permissions                             |
| I4     | A new repository for the sample consumer, and a token that can read packages                         | Your call: a private repo under your account     |
| I4     | A free gitlab.com account and a project for the pipeline (gitlab.com may ask you to verify it first) | Your account                                     |
| I6     | Hosted model keys, only if you want them: each is optional and paid by use with its provider         | `OPENAI_API_KEY` and the like, never in CI       |

On the laptop: the real Jira and Azure Boards calls (I1), `aiqa jira login` against Windows Credential
Manager and the hook on a real commit (I2), the Jenkins and Azure DevOps notifications (I3), and one
try of the VS Code extension (I5), the faster judge, model comparison and healer comparison (I7),
and the three-browser automate run (I8).

## Tools

| Need                         | Choice                                                                     | Licence    |
| ---------------------------- | -------------------------------------------------------------------------- | ---------- |
| HTTP to the trackers         | Node's own `fetch`, with zod on every answer                               | (built in) |
| Webhooks (Slack, Teams)      | Node's own `fetch`                                                         | (built in) |
| Email                        | `nodemailer`, already used by the web app; Mailpit in the stack            | MIT-0      |
| OS secret store              | `@napi-rs/keyring` (Windows Credential Manager, macOS Keychain, libsecret) | MIT        |
| Confluence pages to Markdown | The A5 HTML converter in `rag-engine`                                      | (ours)     |
| Image signing                | cosign through `sigstore/cosign-installer`, keyless                        | Apache-2.0 |
| Image build and push         | `docker/login-action`, `docker/build-push-action`                          | Apache-2.0 |
| Package publishing           | Changesets, already in the repository                                      | MIT        |
| `aiqa init` questions        | Node's own `readline/promises` (no new package)                            | (built in) |
| VS Code extension            | `@types/vscode`, `@vscode/test-electron`, `@vscode/vsce`                   | MIT        |
| Hosted providers             | Their HTTP APIs through Node's own `fetch` (no vendor SDKs)                | (built in) |
| Pull request comment         | `actions/github-script`                                                    | MIT        |
| Live progress                | Server-sent events from Next.js route handlers                             | (built in) |

## CI

| Check                                                    | Where                                                      |
| -------------------------------------------------------- | ---------------------------------------------------------- |
| Adapters against recorded responses, dry-run, allow-list | Every push, GitHub Actions and Jenkins                     |
| New knowledge loaders (fixtures), `rag:eval` unchanged   | Every push; `rag eval --gate` in the nightly               |
| Notifications to Mailpit                                 | `ci.yml` with the stack                                    |
| `aiqa release check`, `/release`, several products       | Every push, web app end to end                             |
| `aiqa init` scaffolds and the scaffold's smoke passes    | Every push                                                 |
| VS Code extension tests and `.vsix` package              | Every push that changes the extension                      |
| Signed images and packages                               | `release.yml` on a version tag                             |
| Preview environment                                      | `kubernetes.yml` on pull requests that change the services |
| GitLab pipeline                                          | gitlab.com, run once by hand                               |
| PR review comment                                        | `pr-review.yml` on every pull request                      |
| Generators, hallucination checks, providers              | Every push, recorded responses                             |
| Prompt regression, quality trends, cost                  | Agents nightly (Jenkins and Azure DevOps)                  |
| Agents as MCP tools, live progress                       | Every push; three browsers in the nightly                  |

## Open questions for you

1. **Start beside Phase 11's laptop runs?** The plan starts I0 now and keeps every Phase 11 measure
   untouched, as Phase 11 did beside Phase 10. The other choice is to finish the laptop runs first.
2. **Approval opening a pull request (I8).** Phase 11 kept local branches and patches with no token in
   the agents. Should `--pr` be built, off by default, or left out? Answered on 20 Dec: built, off by
   default, and a dry run without `--send`.
3. **Which accounts you have:** a Jira Cloud site, a Slack workspace, a Microsoft 365 account for
   Teams, a gitlab.com account, and any hosted model key you want to try (none is needed). Anything you do not have stays on recorded responses.
4. **The consumer repository and image visibility:** a new private repository under your account for
   the consumer, and whether the GHCR images and packages stay private or are made public. Making
   them public is yours to do.
5. **VS Code Marketplace:** the plan builds and tests a `.vsix` you can install by hand. Publishing it
   to the Marketplace needs a publisher account and is public, so it is left out unless you want it.
