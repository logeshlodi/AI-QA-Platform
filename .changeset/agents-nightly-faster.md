---
'@aiqa/shared': patch
'@aiqa/ai-agents': patch
'@aiqa/rag-engine': patch
'@aiqa/cli': patch
---

The agents nightly fits its time again. `AGENT_JUDGE_THINK` turns the judge model's thinking off on its
own; `aiqa rag eval --answers` takes `--max-questions N` (a fixed, even spread over both question sets)
and `--budget M` (stop asking after M minutes and record what was measured). The Jenkins job judges
without thinking, gives a model call 5 minutes, asks 12 RAG questions on weeknights and runs `--ab` and
every question only on Sundays, calls the CLI without pnpm.cmd so an aborted stage stops cleanly, and
limits its report steps to 15 minutes so the results are always archived.
