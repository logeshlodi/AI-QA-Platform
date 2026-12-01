---
name: a11y-audit
description: Audit a page or flow for WCAG 2.2 AA with axe-core and keyboard and screen-reader checks, and turn findings into actionable issues and tests.
---

# Accessibility audit

Automated checks find about a third of accessibility problems; do both kinds.

## Steps

1. Automated: run the page through the a11y check in `packages/playwright-framework/src/checks`
   (axe-core, tags wcag2a, wcag2aa, wcag22aa). Group violations by impact.
2. Keyboard: Tab through the flow. Every control reachable, focus visible, order logical, no trap,
   Escape closes dialogs.
3. Names: every control has an accessible name (`getByRole(..., { name })` finds it); images have alt.
4. Feedback: errors announced (aria-live or focus), not colour alone.
5. Write findings: element, WCAG criterion, impact, fix. Add an `@a11y` spec that fails on serious and
   critical violations, with known exceptions listed by rule and reason.
