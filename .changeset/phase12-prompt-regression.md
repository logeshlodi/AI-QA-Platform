---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Prompt regression: `aiqa agents eval --record` now records each score's prompt version
(`prompt_version`), and `aiqa agents prompt-regression [--max-drop 5] [--strict]` compares each
agent's latest score with the last score of its previous prompt version (`promptScores`,
`promptRegression`, `formatPromptRegression`). The agents nightly runs it with `--strict` behind a
`PROMPT_REGRESSION` parameter, off until Phase 11 is closed.
