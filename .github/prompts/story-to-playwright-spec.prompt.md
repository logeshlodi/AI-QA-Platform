---
description: Turn a user story into a Playwright spec that follows the repository's style
agent: agent
argument-hint: The user story (or test-plan file) and the site or service it is for
tools:
  - read
  - search
  - edit
  - execute
  - todo
---
<!-- Generated from ai-kit/prompts/story-to-playwright-spec.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Write a Playwright spec for the story or test plan given below.

1. Read `.github/instructions/playwright-specs.instructions.md` (or the "Rules by file type" section
   of `AGENTS.md`) and the nearest existing spec for the same site; follow its imports and fixtures.
2. Use the `test-generation-repo-style` skill: reuse existing page objects; add locators or actions to
   them only where missing, following `page-objects.instructions.md`.
3. One test per behaviour, titled by what the user gets; `test.step` for the steps of a journey.
4. Run only the new spec: `pnpm --filter <package> exec playwright test <file> --project=chromium`.
   If it fails, read the error and trace, fix the test (not the assertion's meaning), and run again.
5. Run `pnpm aiqa agents review --files <file> --no-model` and fix every `must` finding.

Report the files changed, the command you ran and its result.
