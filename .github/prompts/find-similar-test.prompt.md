---
description: Find the existing tests, page objects and helpers closest to a feature or scenario
agent: ask
argument-hint: Describe the feature, scenario or behaviour
tools:
  - read
  - search
---
<!-- Generated from ai-kit/prompts/find-similar-test.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Find what already exists for the scenario described below, so new work reuses it.

Search by the domain words (page and API names, field names, error messages), not by guesses at file
names. Look in `packages/*/tests`, `apps/*/tests`, `packages/*/src/{pages,components,flows,screens,clients}`
and `memories/repo/domain/` (the domain knowledge records).

Answer with a short ranked list: path, what it covers, how close it is (same behaviour / same page /
same pattern), and what a new test should reuse from it. Say plainly if nothing similar exists.
