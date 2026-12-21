# From a written test case to a reviewed Playwright spec

Every QA team I know has more written test cases than automated ones. The cases sit in TestRail,
Xray, a spreadsheet or a Gherkin file, and turning each into a spec is slow, careful work. In
[AI-QA-Platform](https://github.com/logeshlodi/AI-QA-Platform) I built a pipeline that does the first
draft and stops where a person has to decide.

## The pipeline

1. **Read.** The reader takes plain steps, Gherkin, CSV, Excel, TestRail and Xray exports, and turns
   each into the same shape (preconditions, steps, data, expected results), shown back before
   anything is generated.
2. **Map.** Each step is matched to the page objects and actions the framework already has, so the
   spec reuses them instead of inventing selectors.
3. **Generate.** A spec is written in the repository's own style, and every expected result becomes
   at least one assertion. It is type-checked, linted and held to the review rules (no fixed waits,
   role locators, no secrets) before it is allowed to run.
4. **Run and fix.** It runs in Chromium with a trace. Triage splits a script problem, which gets up
   to three tries to fix, from a product bug, which gets a bug report instead.
5. **Review.** The result gets a review score and an evidence pack: the parsed case, a map from steps
   to assertions, the diff, the run and the trace. `aiqa automate-approve` is the step where a person
   accepts it, and only then is a branch and patch written.

There is a paste box in the web app (`/automate`) for the same pipeline, so a tester who never opens
a terminal can try it.

## What I measure

An eval of 20 labelled test cases runs the whole pipeline. The gate I set: 15 of the 20 ready to
approve with no hand edits, on the laptop's local model. [Write the result here once it is measured;
until then the case study lists it as "to be measured".]

## What I learned building it

- **Reuse beats generation.** The more a spec leans on existing page objects, the fewer ways it can
  be wrong. Mapping first is what makes the generated code reviewable.
- **Type-check before you run.** A small model writes code that calls methods that do not exist.
  The compiler catches that in a second; a browser run takes a minute to say the same thing worse.
- **Stop at approval.** The pipeline drafts; a person decides. That is what makes it safe to use on a
  real suite.

[Guide 15](../learning/15-agentic-ai-for-testers.md) and the
[agentic plan](../agentic-plan.md) describe the pieces; `pnpm aiqa automate <file> --generate` runs it.
