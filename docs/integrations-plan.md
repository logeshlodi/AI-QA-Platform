# Phase 12 plan: integrations, delivery and enterprise features

Date: 17 Dec 2026. Status: proposed, waiting for your approval. Nothing is built yet.

Phase 11 made the agents work together, but everything they make stays on this machine: a bug report
is a Markdown file, a test case arrives as a pasted file, a failed nightly is seen only by whoever
opens Jenkins, and the framework can be used only from inside this repository. Phase 12 connects the
platform to the tools a team already uses (Jira, Azure Boards, Confluence, Slack, Teams, email) and
delivers it the way a team would take it up (signed images, versioned packages, a set-up wizard, an
editor extension, one dashboard for several projects).

## Where this phase comes from

The enhancement roadmap (30 Nov 2026) calls its Phase 12 "Integrations, delivery and enterprise
features" (6 to 7 days, v4.0). Three items that Phase 11 sent here are added to it
([agentic-plan.md](agentic-plan.md)):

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

The roadmap's gate is kept as the phase's gate: **one bug filed in Jira from a failing run, one Slack
message, one image on GHCR**, with every pipeline green on the closing commit.

The roadmap's Phase 10 ("Gen AI features and AI evaluation") is still not built, apart from the
foundations Sprint A0 took. It is not part of this phase; see [Open questions](#open-questions-for-you).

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
- **I6 (closing Phase 12)** waits for Phase 11 to be closed first.

## Sprints

Each sprint lists what it delivers, one pull request per bullet unless it says otherwise, and the
gate that closes it. Days are working days; the roadmap's 6 to 7 grows to about 9 to 11 with the
three items from Phase 11.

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

Gate: **one Slack message** from a real failing run (and an email in Mailpit in CI); `aiqa release
check` exits 1 on a planted red gate in a unit test and 0 on `main`.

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

### I6. Proof and learning (1 day)

- Learning guide 16, "Integrations and delivery for testers"; about 25 interview questions under a new
  `integrations` quiz topic; rows in `testing-types.md` and `features.md`; `docs/architecture`
  updated with an integrations page and diagram.
- ADR 0022: one adapter interface, dry-run first, hosts from settings, recorded responses in CI.
- The roadmap doc's Phase 12 tasks ticked.
- Phase 12 closed in `STATUS.md`, after Phase 11 is closed.

Gate (the roadmap's): one bug filed in Jira from a failing run, one Slack message, one image on GHCR,
and every pipeline green on the closing commit.

## Pull requests

About 20, each based on `main`. The order inside a sprint is the order below; sprints I3, I4 and I5
do not depend on I1 or I2 and can go in any order once I0 is merged.

| Sprint | Pull requests                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------- |
| —      | This plan (docs only)                                                                           |
| I0     | 1. `packages/integrations`: interface, settings, replay server, dry-run                         |
| I1     | 2. Jira adapter · 3. Azure Boards adapter · 4. TestRail, Xray, Zephyr · 5. bug filing · 6. ids  |
| I2     | 7. Jira, Confluence and Wiki loaders · 8. Jira requirements memory and hook                     |
| I3     | 9. notifiers · 10. wired into the three CI systems · 11. `aiqa release check` and `/release`    |
| I4     | 12. GHCR images, signed · 13. GitHub Packages and the consumer repo · 14. GitLab · 15. previews |
| I5     | 16. several products · 17. `aiqa init` · 18. VS Code extension                                  |
| I6     | 19. guide, quiz, ADR, architecture · 20. Phase 12 closed in `STATUS.md`                         |

## What you need to set up

Nothing here costs money. Each item is needed only for the sprint named; everything else runs with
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

On the laptop: the real Jira and Azure Boards calls (I1), `aiqa jira login` against Windows Credential
Manager and the hook on a real commit (I2), the Jenkins and Azure DevOps notifications (I3), and one
try of the VS Code extension (I5).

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

## Open questions for you

1. **Start beside Phase 11's laptop runs?** The plan starts I0 now and keeps every Phase 11 measure
   untouched, as Phase 11 did beside Phase 10. The other choice is to finish the laptop runs first.
2. **The roadmap's Phase 10** (Gen AI features and AI evaluation: the pull request review agent, risk
   prediction, hallucination checks, prompt regression, the token and cost dashboard, model
   comparison, the faster judge and the rest) is still waiting. The suggestion is to build it as
   Phase 13 and move the roadmap's portfolio phase to Phase 14, so the portfolio shows it.
3. **Which accounts you have:** a Jira Cloud site, a Slack workspace, a Microsoft 365 account for
   Teams, a gitlab.com account. Anything you do not have stays on recorded responses.
4. **The consumer repository and image visibility:** a new private repository under your account for
   the consumer, and whether the GHCR images and packages stay private or are made public. Making
   them public is yours to do.
5. **VS Code Marketplace:** the plan builds and tests a `.vsix` you can install by hand. Publishing it
   to the Marketplace needs a publisher account and is public, so it is left out unless you want it.
