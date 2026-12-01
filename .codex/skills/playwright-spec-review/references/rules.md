# The rules this skill checks

The mechanical ones are implemented in `packages/ai-agents/src/review/rules.ts` (ids below); the
standards they come from are in `CONTRIBUTING.md`, "Coding standards for specs".

| Section      | Rule id                    | Severity | In short                                          |
| ------------ | -------------------------- | -------- | ------------------------------------------------- |
| Waiting      | no-fixed-wait              | must     | no waitForTimeout, sleep, setTimeout, pause       |
| Waiting      | no-visibility-branch       | must     | no `if (await x.isVisible())`                     |
| Waiting      | no-force                   | should   | no `force: true` without a reason                 |
| Locators     | no-xpath                   | must     | getByRole / getByLabel / getByTestId, never XPath |
| Locators     | mobile-xpath-needs-reason  | must     | mobile XPath only with a comment why              |
| Locators     | raw-locator-in-mobile-spec | should   | mobile specs use screen objects                   |
| Locators     | position-needs-reason      | should   | acting on first()/nth() needs a reason            |
| Locators     | raw-locator-in-journey     | should   | journeys use page objects                         |
| Assertions   | assert-in-specs            | should   | page objects do not assert outcomes               |
| Structure    | fixtures-import            | should   | import test from src/fixtures                     |
| Structure    | no-console                 | should   | attach, do not console.log                        |
| Independence | no-serial                  | should   | no serial mode                                    |
| Targets      | no-literal-token           | must     | tokens from env                                   |
| Targets      | no-literal-password        | should   | passwords from the data module                    |
| Titles       | title-says-what-user-gets  | should   | the title names the behaviour                     |

Judgement checks (severity from the consequence): one behaviour per test, assertions that can fail,
titles that match what is asserted, no data shared between tests.
