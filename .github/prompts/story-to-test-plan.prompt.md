---
description: Turn a user story into a risk-based test plan (cases, levels, data, priorities)
agent: agent
argument-hint: Paste the user story and its acceptance criteria, or a path to them
tools:
  - read
  - search
  - todo
---
<!-- Generated from ai-kit/prompts/story-to-test-plan.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Write a test plan for the user story given below (or in the file named).

1. Use the `brainstorming` skill to list what could go wrong: each acceptance criterion, the edges
   around it (empty, maximum, wrong type, unauthorised, slow, concurrent), and what the story does
   not say.
2. Search the repository for code and tests that already cover this area (`find-similar-test`) so the
   plan adds to what exists instead of repeating it.
3. Use `test-data-design` for the data each case needs.
4. Write the plan as a table: ID, scenario (Given / When / Then), level (unit, API, UI, contract,
   load, a11y), priority (P1 blocks release, P2 should run every change, P3 nightly), data, and the
   existing test it extends if any.
5. End with open questions for the product owner: every gap you had to assume an answer for.

Do not write code. Save the plan to `docs/test-plans/<story-id>.md` only if asked.
