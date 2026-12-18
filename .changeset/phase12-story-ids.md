---
'@aiqa/cli': minor
---

Story ids as input (Phase 12, Sprint I1). `aiqa automate SHOP-12` and `aiqa orchestrate --story SHOP-12`
read the story from Jira (or Azure Boards with `--tracker azure`) and write it under `.aiqa/stories/`
for the existing readers: a feature file for Gherkin criteria, Markdown otherwise. `aiqa automate`
also takes the story's test case from TestRail, Xray or Zephyr Scale with `--test-case <id>
--test-tool <tool>`. The text goes through the injection check, and the command says when it holds
text that looks like instructions. Bugs the orchestrated run files in the same tracker are linked to
the story.
