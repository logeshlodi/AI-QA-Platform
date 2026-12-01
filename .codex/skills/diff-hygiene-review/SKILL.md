---
name: diff-hygiene-review
description: 'Check any diff for things that should not be committed: debug leftovers, secrets, focused tests, commented-out code, unrelated changes, generated files, large binaries.'
---

# Diff hygiene review

Look at a diff the way a careful reviewer does in the last minute before a commit.

## Steps

1. `git status --short` and `git diff HEAD` (plus untracked files). Note the stated goal of the change.
2. Check every added line for:
   - debug leftovers: `console.log`, `debugger`, `page.pause()`, `test.only`, `describe.only`;
   - secrets: tokens, keys, passwords, connection strings with credentials (mask them in the report);
   - commented-out code blocks and TODOs without an issue link;
   - absolute local paths (`C:\Users\...`, `/home/...`) and machine names.
3. Check every changed file for:
   - generated files changed without their source (`.github/**`, `.claude/**` without `ai-kit/**`;
     `pnpm-lock.yaml` without a `package.json` change);
   - binaries over 1 MB, reports, traces, `.env`, `review-output/`, `.aiqa/`;
   - changes unrelated to the goal (formatting churn in untouched code).
4. Report findings in the review schema; `must` for secrets, focused tests and missing sources.
