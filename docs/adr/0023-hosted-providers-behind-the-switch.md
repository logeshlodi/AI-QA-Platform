# 0023. Hosted model providers behind the switch, keys optional, the cost of each call

Date: 2026-12-21. Status: accepted, as built in Phase 12, Sprints I6 and I7
([integrations-plan.md](../integrations-plan.md), [models.md](../models.md)).

## Context

Until Phase 12 the agents ran on a local model through Ollama, or on any OpenAI-compatible endpoint
given by hand (ADR 0004, ADR 0014). Teams that already pay for a hosted model want to use it, and the
roadmap asks for OpenAI, Azure OpenAI, Anthropic and Gemini by name. A hosted model sends prompts off
the machine and costs money per token, and both have to stay visible and optional: CI must never call
a model, and a clone with no keys must work as before.

## Decision

- **One switch.** `AGENT_PROVIDER` names the provider; `auto` stays Ollama when `AI_ENABLED=true` and
  off otherwise. A hosted provider is used only when it is named and its own key is set
  (`packages/ai-agents/src/providers/hosted.ts`): OpenAI, Azure OpenAI, Anthropic, Gemini, OpenRouter,
  Groq, Hugging Face, DeepSeek and Qwen.
- **No vendor SDK.** Each provider is reached over its own API's OpenAI-compatible chat endpoint
  through the adapter the repository already used, with structured output, streaming, the AI SDK's
  retries and a time limit on every request. No new package was added.
- **Personal data stays home.** The guardrails treat every hosted label as leaving the machine and
  mask personal data before the prompt is sent; a local model keeps it.
- **Every call has a cost.** A dated price list (`src/providers/prices.ts`, with
  `AGENT_PRICE_PER_MTOK` for anything not on it) prices each call in the run log. `aiqa agents cost`
  and the agents page show a night's tokens by agent and what the same night would cost on each
  listed model, and `aiqa agents compare-models` runs the labelled evals on two models side by side.

## Alternatives considered

- **Each vendor's own SDK.** Better coverage of vendor-only features, at the price of four or more
  SDKs to update and licence-check, and four code paths for retries, streaming and errors. The agents
  need chat with a JSON answer and tools, which the compatible endpoints give.
- **A gateway service (LiteLLM, a proxy).** One more process to run and secure for a feature that
  most clones never turn on.
- **Hosted by default.** It would send prompts off the machine on a fresh clone and need a key in
  CI; the local default keeps both out.

## Consequences

- Choosing a model is a measurement, not a guess: the same evals, gates and cost for any provider.
- A vendor feature with no compatible endpoint is out of reach until it has one, or until a provider
  is given its own adapter.
- The price list ages. It carries its date, the dashboard shows it, and an override wins over it.
- The hosted path is unit tested with recorded responses only; a live call with a real key is a
  laptop step, never CI.
