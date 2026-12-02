---
description: Review the changed lines (uncommitted or against a branch) with the repository's rules
agent: agent
argument-hint: Optional base ref (default HEAD, i.e. uncommitted changes), or "staged"
tools:
  - read
  - search
  - execute
  - todo
---
<!-- Generated from ai-kit/prompts/review-code.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Review the current changes.

1. Run `pnpm review:uncommitted` (`pnpm review:staged` when asked for staged changes only, or
   `pnpm aiqa agents review --base <ref> --no-model`) and read the
   report it writes to `review-output/<time>/`. If `pnpm` is not on the terminal's PATH (an
   editor's terminal often lacks it), run the same script with Node:
   `node scripts/ai-kit/review-uncommitted.mjs [--staged]`. Do not install or enable anything.
2. Use the `playwright-spec-review` skill for spec and page-object files, `diff-hygiene-review` for
   everything, `naming-review` and `design-review` for new modules, and `api-contract-review` for
   schemas or clients. Review only lines the diff changed.
3. Merge the findings with `merged-review-report`: one table, de-duplicated, severity `must`,
   `should` or `consider`, each with file:line, rule, consequence and fix.

Do not edit files unless asked; a review reports.
