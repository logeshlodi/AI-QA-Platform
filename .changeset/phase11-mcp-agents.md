---
'@aiqa/mcp-server': minor
---

Read-only agents as MCP tools (Phase 11, Sprint A1). `diagnose_flaky` returns the flakiest tests in
the run history with a likely cause, a fix and a quarantine note, without rerunning or quarantining
anything. `parse_story` turns a user story into numbered testable conditions plus the gaps and
questions a tester would raise. Agents that write stay behind the chat's approval.
