---
name: mcp-opportunity-mapper
description: 'Find repeated manual steps in testing work that an MCP server tool could do (look-ups, data set-up, environment checks) and sketch the tool: name, inputs, outputs, safety.'
---

# MCP opportunity mapper

Turn repeated manual steps into small, safe tools.

## Steps

1. Gather evidence: runbooks, the person's description, and `.aiqa/ai-kit/tool-use/*.jsonl` (the
   hooks' log) — look for the same commands or look-ups repeated.
2. Drop steps the existing MCP server already covers (`packages/mcp-server/src`).
3. For each candidate: frequency, minutes saved, risk. Read-only first.
4. Sketch the tool: name (verb_noun), description, input schema (zod), output, errors, what it may
   touch, and a test.
5. Rank by minutes saved per week ÷ risk.
