---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

A hallucination check on every agent's answer (`findUngrounded` in `src/grounding.ts`): the quoted
names, numbers and selectors the answer holds that are in none of what the model was given (the
system prompt, the prompt and each tool result). `runAgent` runs it before the agent uses the answer
and returns it as `ungrounded`; the run log keeps it; `aiqa agents eval` prints the count for each
agent and records it beside the score. It measures and does not reject: the agents keep their own
rules for what they throw away. The test-data and API agents turn it off with `grounding: false`.
