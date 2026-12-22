# One login test, five styles

The same two checks (a standard user signs in and sees `Products`; a locked-out user is told why),
written in the five ways test suites are commonly organised. Read them side by side: the behaviour
does not change, only where the steps, the data and the words live.
[Test frameworks and testing concepts](../../../../docs/learning/level-0/10-frameworks-and-concepts.md)
explains each style and when to pick it.

| Style          | Files                                                                                    | The test is…                          | Pick it when                                               |
| -------------- | ---------------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| Plain          | [`1-plain.spec.ts`](1-plain.spec.ts)                                                     | every step written out                | a handful of tests, or a first draft                       |
| Page object    | [`2-page-object.spec.ts`](2-page-object.spec.ts), [`login.page.ts`](login.page.ts)       | user intent; the page class knows how | any suite that will grow                                   |
| BDD (Gherkin)  | [`bdd/login.feature`](bdd/login.feature), [`bdd/login.steps.ts`](bdd/login.steps.ts)     | a scenario in plain words             | business people read and agree the scenarios               |
| Data-driven    | [`4-data-driven.spec.ts`](4-data-driven.spec.ts), [`data/logins.json`](data/logins.json) | one body, one run per row             | the steps are the same, only inputs and outcomes change    |
| Keyword-driven | [`5-keyword-driven.spec.ts`](5-keyword-driven.spec.ts), [`keywords/`](keywords)          | lines of keywords in a `.tsv` file    | people who do not code write tests from a fixed vocabulary |

The page-object, BDD, data-driven and keyword-driven styles share one page object, `login.page.ts`.
That is how real suites mix styles: page objects underneath, with Gherkin, data or keywords on top.

## Run them

```bash
pnpm test:labs                                       # every lab solution and all five styles (what CI runs)
pnpm --filter @aiqa/examples exec playwright test --project=styles      # styles 1, 2, 4 and 5
pnpm --filter @aiqa/examples exec bddgen                                # BDD: make the spec from the .feature
pnpm --filter @aiqa/examples exec playwright test --project=styles-bdd  # then run it
```

The BDD style is run by [playwright-bdd](https://github.com/vitalets/playwright-bdd): `bddgen` writes
an ordinary Playwright spec for each scenario into `.features-gen/` (not committed), so the scenarios
get the same fixtures, traces and reports as any other test.

## Try this

1. Add a row to `data/logins.json` for `problem_user`, and a test to `keywords/login.keywords.tsv`
   for the same user. Which was quicker?
2. Misspell a keyword in the `.tsv` file and run it: the error names the line before any browser opens.
3. Change the Login button's name in `login.page.ts` to `'Sign in'`. Which styles fail? Which file
   would you edit to fix all of them?
