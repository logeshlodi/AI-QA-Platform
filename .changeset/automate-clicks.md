---
'@aiqa/ai-agents': patch
'@aiqa/cli': patch
---

`aiqa automate` keeps each click in the step that names it, and does not click again what a page
object's method already clicked. A slow Ollama answer is no longer dropped after five minutes: Node's
own fetch stops there, so `AGENT_TIMEOUT_MS` above that had no effect.
