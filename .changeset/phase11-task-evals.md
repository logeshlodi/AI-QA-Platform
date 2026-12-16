---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
'@aiqa/web': minor
---

Agent evals that score the whole task: `aiqa agents eval tasks` takes twelve labelled failures through
Triage and the bug agent and records success, tool-call accuracy, steps, tokens and minutes per task.
The run log now keeps each model call's steps, and the web app's agents page charts the recorded scores.
