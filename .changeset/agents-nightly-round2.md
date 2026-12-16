---
'@aiqa/ai-agents': patch
'@aiqa/shared': patch
---

The requirement eval takes the rules' own question wording (a hint after the question mark), the
execution judge's poor sample is poor on every rubric line, and `AGENT_ANSWER_CACHE` keeps model
answers so the agents nightly asks only what changed.
