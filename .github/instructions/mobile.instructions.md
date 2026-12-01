---
applyTo: packages/mobile-framework/**/*.ts
description: Rules for Appium / WebdriverIO mobile tests and screen objects
---
<!-- Generated from ai-kit/instructions/mobile.instructions.md by pnpm ai-kit:sync. Edit the source, not this file. -->

# Mobile (Appium / WebdriverIO)

## Mandatory

- Screen objects in `src/screens/`; specs call their named elements and actions.
- Locators: accessibility ID (`~id`) first, then resource ID, then `UiSelector`.
- Wait with `waitForDisplayed` / `waitUntil` on a named condition, with a message saying what was awaited.
- Specs run against the fake driver (`pnpm test:mobile:fake`) and the emulator; keep both green.
- Capabilities come from config; the app path from env.

## Forbidden

- XPath without a comment saying why nothing else works (a toast has no ID, for example).
- `driver.pause()` or other fixed waits; raw `driver.$()` in specs.
- Device-specific coordinates for taps when an element can be found.

## Error-message template

`<Screen>.<member> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`
