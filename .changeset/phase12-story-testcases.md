---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

`aiqa agents testcases <story>` turns a story into structured test cases: one per acceptance
condition, and one per number limit with the values just below, at and just above it. The cases are
in the plain format `aiqa automate` reads (`--out` writes the file), so a story can go straight to the
planner and the generator. The rules decide what is tested and add nothing the story does not say;
its open questions are listed and noted on the case they are about. A model, when one is configured,
only rewords the cases, and its wording is refused when it changes a step, a result, a number or a
condition id. New in `@aiqa/ai-agents`: `storyTestCases`, `rulesTestCases`, `renderPlainTestCases`
and the `testcases` prompt.
