# @aiqa/langgraph-compare

Sprint A6's comparison: the failure-to-bug workflow (a failed test in, Triage's verdict, a bug report
for a product failure) built on [LangGraph.js](https://github.com/langchain-ai/langgraphjs), next to
the same workflow on this repository's own agent runtime. The result and the reasons are in
[ADR 0021](../../docs/adr/0021-agent-runtime-patterns.md).

This package is an example. Nothing else in the repository depends on it, and LangGraph.js
(`@langchain/langgraph`, MIT) is used here only.

## What is in it

| File             | What it does                                                                            |
| ---------------- | --------------------------------------------------------------------------------------- |
| `src/graph.ts`   | The workflow as a `StateGraph`: `start`, `think`, `tools` and `bug` nodes, checkpointed |
| `src/oracle.ts`  | A scripted model that gives the right answers, so the runtimes compare with no model    |
| `src/compare.ts` | Runs both runtimes on the twelve tasks and scores them with the same `scoreTask`        |
| `src/bin.ts`     | `pnpm agents:compare`                                                                   |

Both versions send the model the same prompt, tools, answer schema and tool budget, and use the same
guardrails and bug agent. Only the loop around the model differs.

## Run it

```bash
npx pnpm agents:compare           # the oracle model: only the runtimes differ
npx pnpm agents:compare --model   # the model in .env (AI_ENABLED=true or AGENT_PROVIDER)
```

It prints a Markdown table (tasks ended right, tool-call accuracy, steps, tokens and time per task)
and names any task the two runtimes ended differently.

The tests (`tests/`) check that both runtimes end every task the same way, stop at the same budget
and fall back the same way when the model fails. They also check that LangGraph carries on from the
bug report after a crash without asking Triage again.
