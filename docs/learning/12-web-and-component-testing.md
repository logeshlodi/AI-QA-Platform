# Testing a web app you own: components, sign-in, accessibility, visuals

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Playwright 7: quality checks](courses/playwright/07-quality-checks.md) and
  [Playwright 3: sign-in](courses/playwright/03-fixtures-page-objects-auth.md)
- **Learning objectives:** by the end you can
  - choose the cheapest level at which a behaviour can be tested;
  - give an app fixed data, so a spec can assert exact numbers;
  - decide when a test should sign in through the real page.

Everything before this stop tested someone else's site (SauceDemo, Restful-Booker) or a service.
`apps/web` is a page the platform owns, so it can be tested at every level, and the levels can be
chosen on purpose.

## Four levels, one job each

| Level      | Where                                 | Catches                                         | Costs                                      |
| ---------- | ------------------------------------- | ----------------------------------------------- | ------------------------------------------ |
| Unit       | `apps/web/tests/session.test.ts`      | Logic with many cases: the return-address check | Nothing; milliseconds                      |
| Component  | `packages/dashboard/tests/components` | A component's states, keyboard use, axe         | A dev server, no back end                  |
| End to end | `apps/web/tests/e2e`                  | Sign-in, routing, real data on real pages       | Keycloak and a built app                   |
| Visual     | `visual.spec.ts` (`@visual`)          | Layout and colour changes nobody asserted       | Baselines per [OS](glossary.md#os), upkeep |

A rule of thumb: test a state where it is cheapest to reach. "No runs recorded" is one story; reaching
it end to end would need an empty database and a sign-in.

## Component tests on stories (Playwright 1.62+)

Read `packages/dashboard/README.md`, then `src/components/TrendChart.story.tsx` and
`tests/components/chart-and-shell.spec.ts`.

- A story is one named state. Prefer a new story to a parameter: stories are documentation you can grep.
- `mount('TrendChart/PassRate')` navigates to the gallery and renders that story; it returns a [locator](glossary.md#locator)
  for `#root`, so queries start there.
- `component.update(props)` re-renders without remounting, so state survives (the [shell](glossary.md#terminal)'s active link).
- The old `@playwright/experimental-ct-react` (components written inside the test file) was removed in 1.63. Its tests
  passed functions as props; stories keep callbacks inside the browser instead.

## Signing in for real

`auth.setup.ts` signs in once through Keycloak's own login page and saves the cookies; the dashboard
specs reuse them (`storageState`). `auth.spec.ts` starts with no session and checks what can go wrong. A wrong password, a person without the role and an open redirect in `returnTo` are refused. So are a changed cookie and a callback with no sign-in behind it. Signing out must end Keycloak's session as well as the app's.

Minting a session cookie in the test would be faster, and many suites do it for the specs that are
not about sign-in. Here the sign-in step runs once per run, so the cost is a few seconds, and the
Keycloak integration stays tested.

## Exact numbers need fixed data

The app reads `AIQA_HISTORY_DIR`, `AIQA_HEAL_DIR` and `AIQA_AGENT_LOG`. The specs point them at a data set that `tests/fixtures/seed.ts` writes before the server starts. So "ui: pass rate 80%, 1 failed, 1 [flaky](glossary.md#flaky-test)" is a fact the spec can assert, not a range.

## Accessibility and visuals

axe runs on every story and every page ([WCAG](glossary.md#wcag) 2.2 AA). It finds missing names, contrast and structure
problems, not whether a chart makes sense without a mouse: `chart-and-shell.spec.ts` checks that by
hand (arrow keys, the table view). Screenshots are compared only in the Linux image that made the
baselines (`PW_VISUAL=1`); a font difference between Windows and Linux is not a [bug](glossary.md#bug).

## Questions to answer out loud

1. Why are the component tests not [end-to-end](glossary.md#e2e) tests with a [fixture](glossary.md#fixture) database?
2. What would break if `requireViewer` were removed from the pages but `proxy.ts` stayed?
3. Why does `safeReturnTo` reject `//evil.example` when it starts with a slash?
4. When would you mint a session cookie in a test instead of signing in through Keycloak?

## Concept: choosing the cheapest level

### What it is

Every behaviour can be tested at several levels: a unit, a component, or the whole app. The
cheapest level is the lowest one where the behaviour really happens.

### Why we need it

Tests of the whole app are slow and have many reasons to fail. If everything is tested there, the
suite takes an hour and nobody trusts it. If nothing is, the parts work and the whole does not.

### Simple explanation

Ask what must exist for this behaviour to happen. Only a function? Write a [unit test](glossary.md#unit-test). A drawn
component? Use a story. Pages, sign-in and data together? Test the app.

Then keep one test per important journey at the top, and put the many small cases at the bottom.

### Analogy

Testing a car. You check the bulb on a bench, the light in the car, and drive once at night. You
do not drive at night to test forty bulbs. The comparison stops at cost: software parts are cheap
to build again and again.

### Diagram

```mermaid
flowchart TD
  B[A behaviour] --> F{Is it one function?}
  F -->|yes| U[Unit test]
  F -->|no| C{Is it one drawn component?}
  C -->|yes| S[Component test on a story]
  C -->|no| L{Only a change in looks?}
  L -->|yes| V[Visual test]
  L -->|no| E[End-to-end test]
```

### Real-world example

A form has thirty rules for a phone number. Thirty browser tests take minutes; thirty unit tests
take a blink. One browser test then shows that the message appears.

### Enterprise and production example

Large teams look at the slowest tests every month and ask which could move down a level. Moving
them often saves more time than buying faster machines.

### In this repository

- [`session.test.ts`](../../apps/web/tests/session.test.ts) tests the return address, with many
  cases, as a unit.
- [`tests/components`](../../packages/dashboard/tests/components) tests states of a component on
  stories.
- [`auth.spec.ts`](../../apps/web/tests/e2e/auth.spec.ts) tests sign-in through the whole app.

### When to use it and when not to

- Use it each time you write a test: ask for a lower level first.
- Use it when a suite becomes slow.
- Do not use it as a reason to have no test of the whole; the joints between parts also break.

### Advantages and disadvantages

| Advantages                             | Disadvantages                                |
| -------------------------------------- | -------------------------------------------- |
| Quick tests with one reason to fail    | You must know the levels and their tools     |
| The few tests at the top stay readable | Mocks at a low level can hide a broken joint |

### Common mistakes

1. Testing every form rule through the browser.
2. Testing the same thing at three levels.
3. Setting up a whole database to reach a state that one story can show.

### Best practices

- Name the bug you want to catch, then pick the level.
- Keep one journey per feature at the top.
- When a top-level test finds a bug, add the small test that would have found it.

### Production recommendations

Watch the time and the failure rate of each level. Let the quick levels block a merge first, so
that people get an answer in minutes.

### Told three ways

- **To a junior engineer:** test it where it is smallest and still real.
- **To a senior engineer:** push cases down to the lowest level that contains the behaviour; keep
  thin journeys on top for integration.
- **In an interview:** "I test a state where it is cheapest to reach. The return-address check is
  a unit test with many cases, an empty chart is a story, and sign-in goes through the real app.
  One journey per feature stays at the top."

### Questions

- **Interview:** Why not test everything end to end?
  <details><summary>Answer</summary>Those tests are slow and can fail for many reasons, so a red one says little.</details>
- **Coding:** At which level do you test "shows a message when there are no runs"?
  <details><summary>Answer</summary>On a story: it is one state of one component.</details>
- **Scenario:** Forty browser tests cover one form and take ten minutes. What do you suggest?
  <details><summary>Answer</summary>Move the rules to unit tests, and keep one or two browser tests for the message and the submit.</details>

## Concept: exact numbers from fixed data

### What it is

A fixed data set is a known collection of records that the app reads during the tests. Because the
input never changes, a spec can assert the exact output.

### Why we need it

With live data, a test can only say "some number is shown". That stays green when the number is
wrong, and the number is the reason the page exists.

### Simple explanation

Write the records before the server starts, and point the app at them with a setting. If the data
holds five results and one failed, the page must say 80%. Anything else is a bug.

### Analogy

A maths exercise with the answer at the back of the book. You can check the method only when you
know the answer. The comparison stops at variety: real life contains cases that no exercise has.

### Diagram

```mermaid
flowchart LR
  D[Fixed records] --> A[The app]
  A --> P["Page: pass rate 80%"]
  D --> K[You compute: 4 of 5]
  K --> C{Equal?}
  P --> C
```

### Real-world example

An invoice program shows a total. "A total is visible" is a poor test. "Three items at 10, 20 and
30 give 60" is a good one.

### Enterprise and production example

Finance teams keep a small, agreed set of records for which every report has been checked by hand.
Each release must give the same reports.

### In this repository

- [`seed.ts`](../../apps/web/tests/fixtures/seed.ts) writes the data before the server starts.
- `AIQA_HISTORY_DIR`, `AIQA_HEAL_DIR` and `AIQA_AGENT_LOG` point the app at it.
- [`dashboard.spec.ts`](../../apps/web/tests/e2e/dashboard.spec.ts) asserts the exact numbers.

### When to use it and when not to

- Use it for every page that calculates or sums.
- Use it for visual tests, where moving data would change the picture.
- Do not use it as the only data; also run against realistic volumes now and then.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                          |
| --------------------------------------------- | -------------------------------------- |
| [Assertions](glossary.md#assertion) are exact | Someone must maintain the records      |
| Failures are easy to understand               | Fixed data can miss unusual real cases |

### Common mistakes

1. Computing the expected number with the same code that the page uses.
2. Changing the data to make a red test green, without asking why.
3. Dates in the data that become "older than 30 days" next month.

### Best practices

- Work out the expected numbers by hand.
- Freeze the clock together with the data.
- Give odd cases a name in the data, such as "run without tests".

### Production recommendations

Keep the data small, in the [repository](glossary.md#repository), and reviewed like code. Check that it holds no real
personal data.

### Told three ways

- **To a junior engineer:** decide the input, so you know the right answer.
- **To a senior engineer:** deterministic seed plus frozen time gives exact assertions; derive
  expectations independently of the code under test.
- **In an interview:** "Our web specs run on seeded history, so I can assert that the pass rate is
  80 percent with one failure and one flaky test. The seed is written before the server starts. A
  range would hide a wrong calculation."

### Questions

- **Interview:** Why is "greater than zero" a weak assertion?
  <details><summary>Answer</summary>A wrong number is usually still greater than zero.</details>
- **Coding:** Data: four passed, one failed. Write the assertion.
  <details><summary>Answer</summary>`await expect(page.getByText('80%')).toBeVisible();`, or better, on the named tile.</details>
- **Scenario:** A dashboard spec fails on the first of every month. Why?
  <details><summary>Answer</summary>The fixed data has dates and the clock is real. Freeze the clock, or make the dates relative.</details>

## Exercises

1. Give the level for: a date format, a closed menu, a refused sign-in, a changed colour.
2. Explain what a story is to a colleague who knows only pages.
3. Find an exact number in the web specs and compute it from the seed yourself.

## Hands-on lab

Run the component tests. If you have Docker, start the stack and run the web suite as well. A
correct result: both end green, and the component tests need no back end.

```bash
pnpm test:components
pnpm stack:up && pnpm test:web
```

## Mini project

Take one page of the web app. List its behaviours and give each a level. Compare your list with
the tests that exist, and write one that is missing at the lowest level that fits.

## Quiz

`pnpm aiqa quiz --topic framework` asks more questions on this subject. Three to start with:

1. What is a story? <details><summary>Answer</summary>One named state of a component.</details>
2. Why are screenshots compared only in one Linux image? <details><summary>Answer</summary>Fonts differ between systems, and that is not a bug.</details>
3. When would you create a session cookie in a test? <details><summary>Answer</summary>When the test is not about sign-in, and signing in costs too much.</details>

## Flashcards

| Front          | Back                                         |
| -------------- | -------------------------------------------- |
| Cheapest level | The lowest level where the behaviour is real |
| Story          | A named state of a component                 |
| Seed data      | Known records written before the test        |
| `storageState` | A saved sign-in that specs reuse             |

## Summary

Pick the lowest level that is still real. Give the app known data and assert exact results. Keep a
few whole journeys, with the real sign-in.

## Revision

In a week, name the four levels in this guide and one bug that only each of them would catch.

## See also

- [ADR](glossary.md#adr) [0015](../adr/0015-one-nextjs-app-and-stories-for-components.md), on stories for components.
- [Testing types 1](courses/testing-types/01-functional-levels.md).
- Next: [Testing AI features](13-testing-ai-features.md).
