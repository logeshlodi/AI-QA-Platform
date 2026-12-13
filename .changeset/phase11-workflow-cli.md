---
'@aiqa/cli': minor
---

`aiqa agents workflow` (Phase 11, Sprint A1): runs a JSON plan of agent steps (`parse-story`,
`triage`, `diagnose-flaky`) one at a time with a checkpoint after each step in `.aiqa/runs/<id>/`.
`--resume <id>` carries on a stopped run from its first unfinished step, and `--list` shows the saved
runs. A plan with an unknown step kind is refused before anything runs; risky steps ask on the
terminal and are declined when there is none.
