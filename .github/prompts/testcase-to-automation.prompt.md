---
description: Turn a manual test case (steps, Gherkin, CSV, TestRail or Xray) into a reviewed Playwright spec
agent: agent
argument-hint: The test case (pasted, or a file in the repository) and the site it is for
tools:
  - read
  - search
  - edit
  - execute
  - todo
---
<!-- Generated from ai-kit/prompts/testcase-to-automation.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Automate the test case given below with the platform's own pipeline (Phase 11, Sprint A4); do not
write the spec freehand.

1. If the test case was pasted, save it under `.aiqa/testcases/` (git ignores that folder) with the
   extension its format needs: `.txt` for manual steps, `.feature` for Gherkin, `.csv` for a sheet or
   a TestRail or Xray CSV export, `.json` for Xray JSON.
2. Read it back: `pnpm aiqa automate <file>`. Show the person each case as it was read, with the
   reader's notes ("No expected result was found", "No page address was given"), and ask them to
   confirm or correct the test case before going on. A wrong reading makes a wrong spec.
3. Generate, run and review: `pnpm aiqa automate <file> --generate --run` (add `--case <id>` for one
   case of several). It writes the spec under `.aiqa/automate/<id>/`, runs it in Chromium with a
   trace, sends script problems back for a fix (three runs in all) and product failures to the bug
   agent, then scores the spec and writes `evidence.md`.
4. Read `evidence.md`. Report the verdict, the score out of 5 with the gate (4), each expected result
   that has no assertion, and every `must` finding. If the run found a product bug, say so and stop:
   the test is right, the application is not.
5. Only when the pack says it is ready, and only on the person's own yes, run
   `pnpm aiqa automate-approve <id>`. It commits the spec alone on a new local `automate/<id>` branch;
   pushing and the pull request are theirs. Never edit the spec between the review and the approval:
   approval refuses a spec whose hash changed.

Report the test case id, the spec's path, the verdict and score, the commands you ran and what they printed.
