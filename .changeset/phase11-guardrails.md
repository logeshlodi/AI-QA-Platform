---
'@aiqa/ai-agents': minor
---

Agent guardrails (Phase 11, Sprint A0). Personal data and secrets (emails, phone numbers, card
numbers, IBANs, JWTs, bearer tokens, API keys) are masked before a hosted model sees them; text in
the input or a tool result that looks like instructions is flagged, the model is warned, and
`guardrails: { injection: 'block' }` refuses instead. A run has a token budget (100,000 by default).
A stopped run raises one `AgentRefusal`, and the run log says `refused (injection)` or
`refused (token-budget)` with what was masked and flagged.
