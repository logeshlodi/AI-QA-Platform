---
name: test-generation-repo-style
description: 'Write Playwright specs and Vitest unit tests that match this repository: same fixtures, page objects, data builders, titles, tags and folder layout as the nearest existing tests.'
---

# Test generation in the repository style

New tests should be indistinguishable from the best existing ones.

## Steps

1. Find the closest existing test (same site or module) and read it end to end. Note: import path of
   `test`/`expect`, fixtures used, page objects, data builders, tags, title style, folder.
2. Playwright: add missing locators/actions to the page object first (described, user-facing), then the
   spec. One behaviour per test; `test.step` for journeys; tags from the docs' tag list.
3. Vitest: one `describe` per function, one `it` per behaviour, no network; fakes from the package's
   `tests/mock.ts` style.
4. Run only the new tests (`incremental-execution`). Fix until green without weakening assertions.
5. Review with `playwright-spec-review`; fix every must.
