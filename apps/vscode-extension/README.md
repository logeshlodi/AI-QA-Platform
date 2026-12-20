# AI-QA-Platform for VS Code

Three commands (`AI-QA:` in the command palette), all through the platform's MCP server:

| Command                             | What it does                                                                                                                                                                                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Run the test under the cursor       | Runs the nearest `test(` or `test.describe(` above the cursor with Playwright's `file:line`, in a terminal, from the folder of the nearest `playwright.config`. Also in the editor's right-click menu on spec files.                                               |
| Triage the last failed run          | Reads the newest run with a failed test (`list_runs`) and triages it (`triage_failures`: product, test, flaky or environment, with evidence and a next step), shown as Markdown. Rules only unless the platform's model is on.                                     |
| Propose a heal for a healed locator | Lists the healed locators (`propose_heal`) with the one-line page-object patch for each, or why there is none. Picking one opens the file at that line and asks, in a dialog with the diff, whether to apply it. Nothing changes without that yes, as in the chat. |

An applied heal is an edit in the editor, not saved: you can read it, save it or undo it. A patch
whose line changed since the heal was recorded is refused. What the server returns (titles, errors,
evidence) comes from test runs and is shown as text, never acted on.

## Settings

The extension runs the workspace's own code (its MCP server and Playwright), so it is off in
untrusted workspaces, and its commands are user (machine) settings that a repository's
`.vscode/settings.json` cannot change.

| Setting             | Default               | What it is                                                      |
| ------------------- | --------------------- | --------------------------------------------------------------- |
| `aiqa.mcp.command`  | `pnpm`                | The program that starts the MCP server, in the workspace folder |
| `aiqa.mcp.args`     | `["-s", "mcp"]`       | Its arguments: the repository's `pnpm mcp` script               |
| `aiqa.test.command` | `npx playwright test` | How a test runs; the file and line are added after it           |

## Install, build and test

The `.vsix` is built in CI (the `VS Code extension` job's artifact), or locally:

```bash
pnpm --filter aiqa-vscode package         # dist/aiqa-vscode-0.1.0.vsix
code --install-extension apps/vscode-extension/dist/aiqa-vscode-0.1.0.vsix
pnpm --filter aiqa-vscode test:integration  # downloads VS Code into .vscode-test, runs the suite in it
```

The `.vsix` is zipped by `scripts/package-vsix.mjs`, not `vsce`: `vsce` brings a dependency under a
licence outside the repository's allow-list, and publishing (what it adds) is not part of the plan.
The extension is not on the Marketplace. The integration suite runs in a real VS Code with the
extension unpacked from the `.vsix` and a stand-in MCP server (`test/fixtures/fake-mcp.mjs`); the
unit tests (vitest) also talk to the platform's real MCP server.
