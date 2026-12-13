---
'@aiqa/ux': patch
---

`checkEscapeCloses` presses Escape only once the menu or dialog is open for everyone (drawn and not inside `aria-hidden="true"`) and the page has painted twice since. SauceDemo's menu shows its items before it counts as open, so an Escape pressed in that gap was ignored and the check failed now and then. Waits now use `waitForFunction`, not a timed loop.
