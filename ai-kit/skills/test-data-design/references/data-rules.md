# Test data rules

- Per test, from the seeded generator (`AIQA_SEED=<n>` replays a failure); never shared between tests.
- A builder with valid defaults and overrides; each case changes only what makes it special.
- Boundaries are named constants (`MAX_QUANTITY`, `JUST_OVER`), not literals in specs.
- No real personal data: faker-based names, `example.test` emails, test card numbers only.
- Created through a fixture, removed in its teardown, even when the test fails.
