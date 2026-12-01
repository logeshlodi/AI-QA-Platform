---
name: test-data-design
description: 'Design the data tests need: builders, seeded generators, boundary values, per-test isolation and clean-up, without real personal data.'
---

# Test data design

Good test data is small, deliberate, isolated and repeatable.

## Steps

1. For each case, write the minimum data that makes it true (one field differs from the default).
2. Look in `packages/test-data-engine` and `packages/playwright-framework/src/data` for existing
   builders; extend them before adding new ones.
3. Builders take overrides: `buildOrder({ quantity: 0 })`. Defaults are valid.
4. Randomness comes from the seeded generator so `AIQA_SEED=<n>` reproduces a failure.
5. Create through the API or database helpers in a fixture; delete in the fixture's teardown.
6. Boundary sets (min, max, just over) are named constants, not magic numbers in specs.
