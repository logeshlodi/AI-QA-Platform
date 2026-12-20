---
'@aiqa/cli': patch
---

`aiqa agents compare heal --result <file>` also writes the healing task's score as JSON, which
`scripts/healer-row.mjs` turns into the Heal row of `docs/agents-vs-playwright.md`;
`scripts/healer-comparison.ps1` runs Playwright's healer comparison end to end on the laptop.
