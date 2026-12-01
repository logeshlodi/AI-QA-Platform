# Review: changes needed

2 must, 1 should, 0 consider (from rules, playwright-spec-review, diff-hygiene-review)

| File:line             | Severity | Rule                      | What and why                    | Fix                |
| --------------------- | -------- | ------------------------- | ------------------------------- | ------------------ |
| tests/cart.spec.ts:12 | must     | no-focused-test           | `test.only` runs one test in CI | remove `.only`     |
| tests/cart.spec.ts:18 | must     | no-fixed-wait             | 2 s sleep: slow and flaky       | wait for `**/cart` |
| tests/cart.spec.ts:21 | should   | title-says-what-user-gets | "test 3" says nothing           | name the behaviour |
