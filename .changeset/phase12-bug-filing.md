---
'@aiqa/cli': minor
'@aiqa/ai-agents': minor
---

The Bug agent files its reports (Phase 12, Sprint I1). `aiqa agents bug --file jira|azure [--send]`
files each report as a Bug with its trace, screenshot and log attached and personal data masked,
linked to `--story`, and keeps the issue key beside the report so it is never filed twice.
`aiqa agents file-bug <reports...>` files reports written earlier. In the orchestrated run,
`--file-bugs jira|azure --send` files the bug step's reports after a yes; the plan's `filesBugs`
input makes the bug step risky, and its output keeps each report's issue or why it was not filed.
