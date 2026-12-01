---
name: merged-review-report
description: Combine findings from several review skills and tools into one de-duplicated, ranked report with a verdict, in markdown and JSON.
---

# Merged review report

Turn many reviewers' findings into the one report a person reads.

## Steps

1. Collect findings (JSON in the review schema) from every skill and from `pnpm review:uncommitted`.
2. Normalise paths to repository-relative with forward slashes.
3. De-duplicate on (file, line, rule). Keep the message with the clearest consequence and fix; record
   all sources.
4. Sort: must, should, consider; then by file and line.
5. Write the verdict line, the counts, and the table:
   `| File:line | Severity | Rule | What and why | Fix |`.
6. Save `review.md` and `review.json` next to each other when asked to write files.
