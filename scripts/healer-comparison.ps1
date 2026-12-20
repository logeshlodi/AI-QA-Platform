# Playwright's healer on the healing task, for the last row of docs/agents-vs-playwright.md
# (Phase 12, Sprint I7). Run it on the Windows laptop from the repository root:
#
#   pwsh scripts/healer-comparison.ps1
#
# It writes the broken spec, puts the prompt for Claude Code on the clipboard, waits while you run
# Playwright's healer in Claude Code, then scores the result the same way ours is scored (3 runs in a
# row, the broken locator replaced, no assertion changed) and fills in the table's Heal row. Nothing is
# committed: read `git diff docs/agents-vs-playwright.md`, then commit it yourself.
#
# Needs: Claude Code signed in (the `claude` command), the Playwright test agents in
# packages/playwright-framework/.claude/agents (they are checked in), and SauceDemo reachable.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }

Step 'Checking what the run needs'
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  throw 'Claude Code is not on PATH (the "claude" command). Install it and sign in, then run this again.'
}
$healer = 'packages/playwright-framework/.claude/agents/playwright-test-healer.md'
if (-not (Test-Path $healer)) { throw "Playwright's healer agent is missing: $healer" }
try {
  Invoke-WebRequest -Uri 'https://www.saucedemo.com/' -Method Head -TimeoutSec 20 -UseBasicParsing | Out-Null
} catch {
  throw 'SauceDemo does not answer (https://www.saucedemo.com/). The task runs against it; try again later.'
}
Write-Host 'Claude Code, the healer agent and SauceDemo are all there.'

Step 'Writing the healing task'
pnpm -s aiqa agents compare heal-task
if ($LASTEXITCODE -ne 0) { throw 'Could not write the healing task.' }

$prompt = 'Use the playwright-test-healer agent to fix tests/generated/heal-task.spec.ts.'
Set-Clipboard -Value $prompt
Step 'Your turn in Claude Code'
Write-Host @"
1. Open a second terminal in packages/playwright-framework and run: claude
2. Paste the prompt (it is on the clipboard):
     $prompt
3. Let the healer finish. Allow its edits to tests/generated/heal-task.spec.ts only.
"@
$started = Get-Date
Read-Host 'Press Enter here when the healer has finished' | Out-Null
$minutes = [math]::Round(((Get-Date) - $started).TotalMinutes, 1)

Step 'Scoring the healed spec'
New-Item -ItemType Directory -Force reports | Out-Null
pnpm -s aiqa agents compare heal --result reports/healer-comparison.json
$scored = $LASTEXITCODE
if (-not (Test-Path reports/healer-comparison.json)) { throw 'The score was not written; see the output above.' }

Step 'Filling in the Heal row'
node scripts/healer-row.mjs reports/healer-comparison.json --minutes $minutes
Write-Host "`nRead the change with: git diff docs/agents-vs-playwright.md"
if ($scored -ne 0) { Write-Host 'The healed spec did not pass every check; the row says which.' -ForegroundColor Yellow }
