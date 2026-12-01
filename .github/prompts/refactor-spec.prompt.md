---
description: Refactor a Playwright spec to the repository's standards without changing what it tests
agent: agent
argument-hint: Path of the spec to refactor
tools:
  - read
  - search
  - edit
  - execute
  - todo
---
<!-- Generated from ai-kit/prompts/refactor-spec.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Refactor the spec named below so it meets the standards, keeping every behaviour it checks.

1. Run the spec first and note which tests pass. A refactor starts from green.
2. Run `pnpm aiqa agents review --files <spec> --no-model`; list the findings.
3. Fix them one kind at a time: move raw locators into page objects, replace fixed waits with named
   conditions, split tests that check two behaviours, rename vague titles, move set-up into fixtures.
4. Run the spec after each kind of change. The same tests must pass, with the same assertions.
5. Show the before/after review counts and the run result.

Never weaken an assertion to make a test pass.
