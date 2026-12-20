---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
'@aiqa/web': minor
---

Tokens and cost: `tokenUsage` sums the run log's tokens per day and agent, `costOnEachModel` prices
them on every model of the dated price list, and `formatCost` prints both. `aiqa agents cost [--day]`
shows one day; the web app's agents page charts tokens per night and shows the latest night by agent
and on each hosted model, once a model call has recorded its tokens.
