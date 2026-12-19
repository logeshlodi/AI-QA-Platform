---
'aiqa-vscode': minor
'@aiqa/mcp-server': minor
---

A VS Code extension (`apps/vscode-extension`, not on the Marketplace): run the Playwright test under
the cursor, triage the newest failed run, and propose a heal, all through the platform's MCP server.
A heal is applied in the editor only after a person approves its diff, and refused if the line changed
since. The `.vsix` is built in CI and tested in VS Code (stable and 1.100.0). New MCP tool
`propose_heal`: for healed locators, the one-line page-object patch as a diff, or why there is none;
it writes nothing.
