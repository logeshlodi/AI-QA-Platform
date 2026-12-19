---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
'@aiqa/web': minor
---

`aiqa release check` reads every gate's latest result (each suite's newest run, the flaky
quarantine, the k6 SLO thresholds, the UX scorecard, the mutation score and the agent quality
evals) and prints the Release agent's go or no-go note by its rules alone, with exit code 1 on
no-go. The web app's new `/release` page shows the same result, gate by gate, with links to the
evidence.
