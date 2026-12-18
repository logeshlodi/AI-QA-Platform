---
'@aiqa/integrations': minor
'@aiqa/shared': minor
'@aiqa/cli': minor
---

TestRail, Xray and Zephyr Scale adapters (Phase 12, Sprint I1): one `TestManagementAdapter` reads a
test case through each tool's API and publishes a run's results, a dry run unless sent.
`resultsFromPlaywright` turns Playwright's JSON report into results for the cases its tests name.
`aiqa results publish --to testrail|xray|zephyr --report <file> [--send]` does both from the command
line. New settings: `TESTRAIL_URL`, `TESTRAIL_USER`, `TESTRAIL_API_KEY`, `XRAY_CLIENT_ID`,
`XRAY_CLIENT_SECRET`, `XRAY_URL`, `ZEPHYR_API_TOKEN`, `ZEPHYR_URL`.
