# Repo style checklist for generated tests

- `import { test, expect } from '../../src/fixtures'` (never `@playwright/test` in a package spec).
- Page objects from fixtures; new locators go into the page object with `.describe()`.
- Titles say what the user gets; tags from the docs' list (`@smoke`, `@regression`, …).
- One behaviour per test; `test.step` names journey steps.
- Vitest: `describe` per function, `it` per behaviour, no network, fakes in `tests/mock.ts` style.
- Run it; fix until green without weakening an assertion; review with playwright-spec-review.
