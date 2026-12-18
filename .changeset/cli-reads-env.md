---
'@aiqa/shared': minor
'@aiqa/cli': patch
'@aiqa/langgraph-compare': patch
---

`pnpm aiqa` and `pnpm agents:compare` now read the repository's `.env`, as the setup guide always said
they did. Before, only the MCP server read it, so `AI_ENABLED=true` in `.env` left the model off and the
model runs asked for it. A variable already set in the shell or a pipeline keeps its value. New in
`@aiqa/shared`: `loadEnvFileIfPresent` and `repoEnvFile`.
