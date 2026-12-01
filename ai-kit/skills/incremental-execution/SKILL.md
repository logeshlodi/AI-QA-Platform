---
name: incremental-execution
description: Run only the tests affected by a change (by file, impact map or tag), then widen step by step, so feedback takes seconds instead of the whole suite.
---

# Incremental test execution

Run the smallest set that can fail because of this change, then widen.

## Steps

1. List changed files (`git diff --name-only <base>`).
2. Map them to tests:
   - a spec → itself; a page object, flow or fixture → specs that import it (search imports);
   - package source → that package's unit tests (`pnpm test:unit -- packages/<pkg>`);
   - `test-impact.json` maps source areas to suites when an import search is not enough.
3. Run in rings: (1) the directly affected tests, one browser; (2) `@smoke`; (3) the package's whole
   suite; (4) what CI runs (`pnpm lint`, `pnpm typecheck`, `pnpm test:unit`).
4. Stop at the first ring that fails and hand over to `flaky-test-investigation`.
