---
'@aiqa/shared': patch
'@aiqa/ai-agents': patch
'@aiqa/cli': patch
'@aiqa/playwright-framework': patch
---

`aiqa automate` works with a small local model. Code writes the spec around the steps of a test case and
the model only the statements inside them, from a prompt that fits its window. `AGENT_CONTEXT_TOKENS`
(default 8192) sets that window for Ollama, which silently cut the start of longer prompts. A step must
do its action and check its own expected values, and a new spec is corrected once before a failure is
reported as a product bug.
