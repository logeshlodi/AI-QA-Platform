---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

`aiqa agents compare-models <a> <b>`: the labelled agent evals on two models, each named as
`provider:model`, side by side in one Markdown report (`compareModels`, `formatModelComparison`,
`modelEnv`). A model that does not answer is reported as not run, and the comparison goes on.
