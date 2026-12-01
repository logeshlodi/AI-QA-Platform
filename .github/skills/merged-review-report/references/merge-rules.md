# How findings are merged

1. Key: file (repository-relative, forward slashes) + line + rule.
2. Same key from several reviewers: one finding; keep the message that names the consequence and the
   fix most clearly; list every source.
3. Different rules on the same line stay separate: they need different fixes.
4. Order: must, should, consider; then file; then line.
5. Verdict: "changes needed" if any must remains; "ready with suggestions" if only should/consider;
   "ready" if none.
