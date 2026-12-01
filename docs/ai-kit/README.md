# The AI engineering kit

One set of instructions, prompts, agents, skills and hooks, written once in [`ai-kit/`](../../ai-kit/README.md)
and copied into the places GitHub Copilot, Claude Code and Codex each look for them. The point is that
every assistant follows the same rules as a person reviewing the code, and that the rules are checked
in CI like the code is.

```mermaid
flowchart LR
  src["ai-kit/<br/>instructions, prompts, agents,<br/>skills, hooks"] -- "pnpm ai-kit:sync" --> gh[".github/<br/>Copilot"]
  src --> cl["CLAUDE.md, .claude/<br/>Claude Code"]
  src --> cx["AGENTS.md, .codex/<br/>Codex and others"]
  ci["CI: pnpm ai-kit:check"] -. "fails on drift or an invalid card" .-> gh & cl & cx
```

## What is in it

| Part          | How many                   | What it is for                                                                                                                                   |
| ------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Instructions  | 1 general + 6 by file type | The rules: mandatory, forbidden, and one error-message template (what, rule, consequence, fix)                                                   |
| Prompts       | 8                          | Repeatable requests: story → test plan, story → spec, story → skeleton, find a similar test, review, refactor a spec, app docs, new instructions |
| Agents        | 6                          | Roles with their tools and skills: code reviewer, test planner, test generator, test healer, domain knowledge extractor, release reviewer        |
| Skills        | 28                         | How to do one job well, each with a skill card, an output schema, references, a checking script, examples and an eval                            |
| Hooks         | 3                          | Block unsafe commands, log every tool call (secrets masked), format each edited file                                                             |
| Domain memory | 13 record kinds            | Facts about the system as checked JSON lines in [`memories/repo`](../../memories/repo/README.md)                                                 |

The skills, by family:

- **Review**: playwright-spec-review, diff-hygiene-review, naming-review, design-review,
  api-contract-review, merged-review-report.
- **Planning**: brainstorming, writing-plans, test-data-design, requirements-checker.
- **Writing and running tests**: test-generation-repo-style, incremental-execution,
  flaky-test-investigation, locator-healing, k6-load-design, a11y-audit, dependency-upgrade.
- **Domain knowledge**: domain-knowledge-looper, service-boundary-mapper, pattern-extractor,
  schema-collection-extractor, scheduled-job-extractor, saga-extractor, extraction-gap-analyzer,
  memory-synthesizer.
- **Operations and routing**: mcp-opportunity-mapper, ops-workflow-analyzer, skill-catalog-router.

Not sure which to use? Ask any assistant to use `skill-catalog-router`.

## Using it

After cloning, or after pulling a change to `ai-kit/`, nothing needs installing: the generated files
are committed. Each assistant picks them up when it opens the folder.

|          | GitHub Copilot (VS Code)                                                   | Claude Code                      | Codex CLI                                        |
| -------- | -------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------ |
| Rules    | `.github/copilot-instructions.md` always, `.github/instructions/*` by path | `CLAUDE.md` → `AGENTS.md`        | `AGENTS.md`                                      |
| A prompt | type `/story-to-test-plan` in chat                                         | type `/story-to-test-plan`       | paste `ai-kit/prompts/<name>.prompt.md`          |
| An agent | pick it in the agent drop-down                                             | "use the code-reviewer subagent" | ask it to follow `ai-kit/agents/<name>.agent.md` |
| A skill  | used automatically when the request matches; or "use the a11y-audit skill" | same                             | same, from `.codex/skills`                       |
| Hooks    | `.github/hooks/ai-kit.json` (preview: VS Code's agent hooks)               | `.claude/settings.json`          | —                                                |

Hooks run `node scripts/ai-kit/hooks/*.mjs` from the repository root. To switch them off for yourself
in Claude Code, override them in `.claude/settings.local.json` (git-ignored). VS Code's agent hooks are
a preview feature; if your version does not run them, the guard still applies in Claude Code and the
review still runs in CI.

What the hooks do:

- **guard-command** refuses `rm -rf` on `/`, `~` or `*`, recursive deletes of a drive, `git push`
  (you push), `git reset --hard`, `git clean -fdx`, piping a download into a shell, disk formatting,
  shutdowns, publishing packages, `--no-verify`, writing to `.env`, and `k8s:down`. The assistant is
  told why and what to do instead.
- **record-tool-use** appends each tool call to `.aiqa/ai-kit/tool-use/<session>.jsonl`, with tokens,
  keys and passwords masked. These logs feed `mcp-opportunity-mapper`.
- **after-edit** runs Prettier and ESLint's safe fixes on the file just edited.

## Changing it

1. Edit files under `ai-kit/` (never the generated copies; each says so at the top).
2. `pnpm ai-kit:sync` writes the copies and removes stale ones.
3. `pnpm ai-kit:check` is what CI runs: drift check plus `scripts/ai-kit/validate.mjs`, which checks
   every skill card against [the schema](../../scripts/ai-kit/card-schema.mjs), that the files a card
   names exist, that workflow links point at real skills, that every skill has its full folder
   anatomy, that every eval's golden answer passes, and that instructions, prompts and agents have
   their front matter.
4. Bump the skill's card `version` (or the prompt's `x-version`) when its behaviour changes: eval
   scores are recorded per version.
5. Commit `ai-kit/` and the generated files together.

### Skill folder anatomy

Every skill has the same folders, and the validator fails a skill that is missing one:

| Path                       | Holds                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `SKILL.md`                 | How to do the work (front matter `name`, `description`); what assistants load                          |
| `skill-card.yaml`          | What it is for, inputs, outputs, workflow links, quality rules, version, and where its eval is         |
| `assets/`                  | The JSON schema of its output (named by the card's json output)                                        |
| `references/`              | The background it relies on: rule lists, tables, checklists                                            |
| `scripts/check-output.mjs` | `node scripts/check-output.mjs <out.json> [--expected evals/expected.json]`: checks shape and findings |
| `examples/`                | Worked examples, including `sample-output.json`: the golden answer to the eval                         |
| `evals/`                   | A fixture with planted issues (`*.txt`, so no tool lints it) and `expected.json`: what must be found   |

A new skill: copy a similar skill's folder and change every file.

### Evals for the kit

`expected.json` lists `mustFind` patterns (each with an id and why it matters), optional
`mustNotFind` patterns (a false alarm the fixture invites, or a secret that must be masked), and a
`gate` (default 80 % of `mustFind`). Patterns are case-insensitive regular expressions matched against
the output, so a finding counts wherever the skill puts it. Prompts have the same in
`ai-kit/prompts/evals/<name>/` (fixture, expected, sample answer), and their version in `x-version`.

| Command                                | What it does                                                                                                                                | Where it runs          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `pnpm ai-kit:check`                    | Every golden answer fits its schema and passes its eval: the eval and the skill agree                                                       | CI, every change       |
| `pnpm aiqa agents eval kit --check`    | The same, as a report per skill and prompt; `--skill <name>` for one                                                                        | Anywhere               |
| `pnpm aiqa agents eval kit [--record]` | The configured model does each skill's and prompt's work from its own text; recall per eval, recorded as suite `kit-evals` with the version | Jenkins agents nightly |

The scoring is one module, [`scripts/ai-kit/skill-output.mjs`](../../scripts/ai-kit/skill-output.mjs),
used by the validator, the eval runner and every skill's `check-output.mjs`.

## Domain knowledge memory

`pnpm knowledge:scan` reads the code and writes records for services, endpoints (OpenAPI, Next.js
routes, gRPC), topics, zod schemas, tables and configuration. People and the
`domain-knowledge-extractor` agent add what a scanner cannot read: business rules, state machines,
permissions, integrations, scheduled jobs and the glossary. `pnpm knowledge:check` (in CI) validates
every record, and `pnpm knowledge:summary` writes the token-budgeted digest assistants read first.

## Reviewing before you commit

`pnpm review:uncommitted` reviews everything not yet committed; `pnpm review:staged` (or
`.\scripts\review-uncommitted.ps1 -Staged`) reviews only what `git add` has staged, as staged:
exactly what the next commit records, even when a file was edited again after staging.
[QUICKSTART_REVIEW.md](../../QUICKSTART_REVIEW.md) is the two-minute version;
[CODE_REVIEW_GUIDE.md](../../CODE_REVIEW_GUIDE.md) explains severities, the finding format and who
reviews what.

## The gate: the same review from three places

The kit is done when the same review skill, run from Copilot, Claude Code and the command line on a
seeded diff, finds every planted issue. The seeded spec and its expected findings are in
`ai-kit/skills/playwright-spec-review/evals/`: thirteen rule findings, two judgement findings, and one
line opted out with a reason that must not be reported.

- **Command line** (automatic, in CI): `scripts/tests/ai-kit.test.ts` runs the review rules on the
  seeded spec and fails unless they report exactly the thirteen expected findings.
- **Claude Code and Copilot** (by hand, after a change to the review skill):
  1. Copy `seeded.spec.ts.txt` to `packages/playwright-framework/tests/journeys/seeded.spec.ts` (do not
     commit it).
  2. Claude Code: `/review-code`. Copilot (agent mode): `/review-code`.
  3. Compare each report with `expected.json`: every `rules` and `judgement` entry found, line 24 not
     reported. Write the result in [the samples log](samples.md).
  4. Delete the copied spec.
