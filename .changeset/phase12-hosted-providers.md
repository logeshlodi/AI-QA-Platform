---
'@aiqa/ai-agents': minor
'@aiqa/shared': minor
---

Hosted model providers behind the agents' switch: `AGENT_PROVIDER=openai`, `azure-openai`, `anthropic`
or `gemini`, each with `AGENT_MODEL` and its own key (`OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT` and
`AZURE_OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`). Each is reached over its vendor's
OpenAI-compatible chat API through the adapter already in the repository (no vendor SDK, no new
package), with a JSON schema for the answer, streaming, retries with backoff and a time limit per
request (`AGENT_REQUEST_TIMEOUT_MS`). Ollama stays the default and `auto` never picks a hosted
provider; personal data is masked for all of them. The run log records each call's cost in USD from a
dated price list (`PRICE_LIST`, `callCost`), or from `AGENT_PRICE_PER_MTOK` for a model not on it.
