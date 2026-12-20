---
'@aiqa/mcp-server': minor
---

Every agent the CLI runs is now an MCP tool: `plan_page`, `generate_spec`, `review_spec`, `review_heals`, `analyse_story`, `draft_bugs`, `release_note` and `automate_test_case`. Tools that write give a dry run and write inside the repository only when the caller passes `approve: true`.
