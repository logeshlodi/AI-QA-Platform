---
name: flaky-test-investigation
description: 'Find why a test fails intermittently: reproduce it, classify the cause (product, test, data, order, environment) from traces and history, and propose the smallest honest fix.'
---

# Flaky test investigation

A flaky test is a bug in the test, the product or the environment. Find which.

## Steps

1. Reproduce: run alone, then `--repeat-each=20`, then with the suite's workers, then shuffled
   (`pnpm test:shuffle`). Note the failure rate in each.
2. Read the evidence: trace (actions, network, console), screenshot, error, and the history in the
   dashboard (`.aiqa` history) for when it started.
3. Classify with `references/causes.md`: timing race, shared data, order dependence, locator matching
   several elements, environment (site down, rate limit), or a real product bug.
4. Fix at the cause: a named wait, per-test data, a narrower locator, a test lock, a skip on a down
   target. A product bug gets a bug report, not a test change.
5. Verify with the same repetition that showed the failure.

## Files in this skill

- `skill-card.yaml`: inputs, outputs, quality rules and scenarios.
- `references/causes.md`
- `examples/`: worked examples.
