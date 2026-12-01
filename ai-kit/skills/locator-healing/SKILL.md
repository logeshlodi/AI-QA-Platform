---
name: locator-healing
description: 'Repair a locator broken by a UI change: find the element by its user-facing role and name, update the page object once, and record the change for the self-healing engine.'
---

# Locator healing

Heal the locator in one place, with a locator that will survive the next change.

## Steps

1. Confirm it is a locator problem: the element exists for a user (screenshot, accessibility snapshot),
   but the locator does not match it, or matches several.
2. Read the accessibility tree (Playwright MCP `browser_snapshot` or `page.accessibility`) and choose,
   in order: role + name, label, placeholder, text, test id.
3. Check it matches exactly one element (`await expect(locator).toHaveCount(1)` in a scratch run).
4. Update the page object property, keep its `.describe()`, and run the affected specs.
5. If the self-healing engine proposed the fix, record accept/reject so its memory learns.
