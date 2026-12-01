---
applyTo: "**/*.spec.ts"
description: Rules for Playwright specs (UI, API, data, journeys, labs)
---
<!-- Generated from ai-kit/instructions/playwright-specs.instructions.md by pnpm ai-kit:sync. Edit the source, not this file. -->

# Playwright specs

## Mandatory

- Import `test` and `expect` from the package's `src/fixtures`; get page objects from fixtures.
- Title says what the user gets: `a locked-out user is refused with a reason`.
- One behaviour per test; `test.step` names the parts of a longer journey.
- Web-first assertions (`await expect(locator).toHaveText(...)`); wait for named conditions
  (`waitForResponse`, `toHaveURL`, `expect.poll`).
- `test.use({ targetName })` names the demo site; a site that is down skips, not fails.
- Data per test, from a seed (`AIQA_SEED` replays a failure); clean up in the fixture.
- Tags (`@smoke`, `@regression`, `@a11y` …) in the title or `tag` option, from the tag list in the docs.

## Forbidden

- `page.locator('//…')` or `xpath=`; raw selectors when a page object has the element.
- `waitForTimeout`, sleeps, `isVisible()` in `if`, assertions inside `if`.
- `test.only`, `describe.serial`, depending on another test's data or order.
- Literal passwords or tokens (use the fixtures' users and `process.env`).

## Error-message template

`<file>:<line> — <what> breaks "<rule>": <consequence>. <fix>.`
