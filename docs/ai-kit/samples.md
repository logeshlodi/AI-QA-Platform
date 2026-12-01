# AI kit samples log

Where the kit's shapes came from, and the record of the review gate. The patterns were studied from
GitHub Copilot customisation samples; only their structure was reused (skill folder anatomy, skill
cards, prompt and agent front matter, per-session tool logs). No names, rules, mappings or code from
those samples are in this repository: every rule here comes from `CONTRIBUTING.md` and this code.

## Patterns adopted

| Pattern                                                                        | Used for                                       | Where                                               |
| ------------------------------------------------------------------------------ | ---------------------------------------------- | --------------------------------------------------- |
| Skill folder: SKILL.md + assets + references + scripts + examples              | every skill                                    | `ai-kit/skills/*`                                   |
| Skill card with discovery, inputs, outputs, workflow, quality rules, scenarios | choosing and checking skills                   | `skill-card.yaml`, `scripts/ai-kit/card-schema.mjs` |
| JSON report schema per review skill                                            | merging findings from several reviewers        | `playwright-spec-review/assets/REPORT_SCHEMA.json`  |
| Path-scoped instructions with Mandatory / Forbidden lists                      | rules by file type                             | `ai-kit/instructions/*.instructions.md`             |
| Prompt files with agent, argument hint and tools                               | repeatable requests                            | `ai-kit/prompts/*`                                  |
| Custom agents naming their tools and skills                                    | review, plan, generate, heal, extract, release | `ai-kit/agents/*`                                   |
| Tool-use log per session as JSON lines                                         | audit and finding automation chances           | `scripts/ai-kit/hooks/record-tool-use.mjs`          |
| Domain memory as JSONL with a scanner, looper and summary                      | giving assistants the system's facts           | `memories/repo`, `scripts/ai-kit/knowledge`         |
| Review of uncommitted work into a dated output folder                          | review before commit                           | `scripts/review-uncommitted.*`                      |

## Review gate runs

| Date       | Runner                                     | Rule findings (of 13) | Judgement (of 2) | Opt-out respected | Notes                                        |
| ---------- | ------------------------------------------ | --------------------- | ---------------- | ----------------- | -------------------------------------------- |
| 2026-12-01 | CLI rules (`scripts/tests/ai-kit.test.ts`) | 13                    | —                | yes               | runs in CI on every change                   |
|            | Claude Code `/review-code`                 |                       |                  |                   | to be run after the first sync on the laptop |
|            | Copilot agent mode `/review-code`          |                       |                  |                   | to be run after the first sync on the laptop |
