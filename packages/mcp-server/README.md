# mcp-server

The platform's own MCP server. Playwright ships the MCP server that drives a browser; this one serves
the platform's data to any MCP client (Claude Code, VS Code, the Phase 5 chat app).

| Tool               | What it returns                                                                     |
| ------------------ | ----------------------------------------------------------------------------------- |
| `list_runs`        | Recorded runs, newest first, with pass rate and failure counts                      |
| `run_failures`     | The failed and flaky tests of a run, with the first line of each error              |
| `flaky_tests`      | Tests that passed only on retry or flipped between runs                             |
| `perf_trends`      | Performance metrics against their usual level, regressions first                    |
| `heal_events`      | The self-healing audit trail                                                        |
| `propose_heal`     | For healed locators, the one-line page-object patch as a diff, or why there is none |
| `make_test_data`   | Seeded customers, products, orders or a whole shop                                  |
| `triage_failures`  | The Triage agent's verdict for each failed test of a run                            |
| `diagnose_flaky`   | The flakiest tests, each with a likely cause, a fix and a quarantine note           |
| `parse_story`      | A user story's testable conditions, with the gaps and questions a tester would ask  |
| `knowledge_search` | Passages from the repo's docs, ADRs, code and run history, with file, line, trust   |

The other agents the CLI runs are tools too (Phase 12, I8):

| Tool                 | Agent and what it returns                                                          | Writes, with `approve: true`   |
| -------------------- | ---------------------------------------------------------------------------------- | ------------------------------ |
| `plan_page`          | Planner: a test plan from a page's accessibility tree                              | `specs/<name>.plan.md`         |
| `generate_spec`      | Generator: one spec for a planned scenario, retried once on a review-rule must-fix | `tests/generated/<name>`       |
| `review_spec`        | Spec review: CONTRIBUTING's rules with line numbers, and the model's notes         | nothing                        |
| `review_heals`       | Healing review: each healed locator's page-object patch and pull-request text      | the patches, no branch         |
| `analyse_story`      | Requirement: a story's conditions, the questions its gaps raise, what covers each  | nothing                        |
| `draft_bugs`         | Bug: a report with evidence for each failure Triage calls a product bug            | `.aiqa/bugs/`                  |
| `release_note`       | Release: go or no-go from every gate's result, go only when every gate passed      | nothing                        |
| `automate_test_case` | Test case to automation: a written case read back, and a spec for each case        | `tests/generated/<id>.spec.ts` |

The first eleven tools only read. A tool in the second table that writes gives a dry run, the result
and the path it would write, and writes inside the repository only when the caller passes
`approve: true`, the CLI's `--apply`; a client asks a person first. Specs are checked by the review
rules here, not run, since a run starts browsers: `aiqa agents generate` and `aiqa automate --run` run
them. Filing a bug in Jira or Azure Boards stays in the CLI (`aiqa agents file-bug`). Start it with `pnpm mcp`; the repository's `.mcp.json` registers it for Claude
Code as `aiqa`. `triage_failures` uses a model only when one is configured (`AI_ENABLED=true` or
`AGENT_PROVIDER`, see `.env.example`); otherwise it answers from rules. `diagnose_flaky` does the
same and never reruns or quarantines anything; `parse_story` uses rules only. Quarantine and heal
branches stay in the web app's chat and the CLI, where a person approves each write.
`propose_heal` writes nothing either: the VS Code extension (`apps/vscode-extension`) shows its diff
and applies it in the editor only after a person says yes, and refuses it if the line changed since. `knowledge_search` reads the local index that `pnpm aiqa rag index`
builds (`@aiqa/rag-engine`), only when `RAG_ENABLED=true`, and says so when it is off or there is no index;
run output in it is marked `untrusted`. Besides `source` and `trustedOnly` it takes `kind` (markdown,
typescript, jsonl, record) and `since` and `until` (YYYY-MM-DD, inclusive), and each hit says its date
when it has one.

## Playwright MCP

This package also holds the set-up for Playwright's browser MCP server (`@playwright/mcp`):
`playwright-mcp.config.json` turns every capability on (72 tools), and the root `.mcp.json` registers
it as `playwright`. It runs on the repository's Playwright 1.66.0 through an override in
`pnpm-workspace.yaml`. `tests/playwright-mcp.test.ts` checks the tool groups in the unit suite;
`pnpm test:mcp:playwright` drives a browser through every group. See
[docs/playwright-mcp.md](../../docs/playwright-mcp.md).
