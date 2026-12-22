# Test frameworks and testing concepts

Chapter-template: v1

## About this chapter

- **Read time:** 45 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [JavaScript from zero](08-javascript-from-zero.md), [TypeScript from zero](09-typescript-from-zero.md)
- **Learning objectives:** by the end you can
  - explain what a [test framework](../glossary.md#test-framework) gives you that a plain script does not;
  - tell [TDD](../glossary.md#tdd), [BDD](../glossary.md#bdd) and [ATDD](../glossary.md#atdd) apart, and [shift-left](../glossary.md#shift-left) from shift-right;
  - name the ways tests are structured ([data-driven](../glossary.md#data-driven-testing), [keyword-driven](../glossary.md#keyword-driven-testing), hybrid, [page object](../glossary.md#page-object), [screenplay](../glossary.md#screenplay));
  - read the [test pyramid](../glossary.md#test-pyramid) and the trophy, and pick a framework for a job from the comparison table.

## Concept: what a test framework is

### What it is

A **test framework** is a library and a set of rules for writing and running tests. It gives you a
way to declare tests, a **[runner](../glossary.md#runner)** that finds and runs them, **[assertions](../glossary.md#assertion)** that check results, and a
**report** that says what passed and failed.

### Why we need it

You could test with a plain script and `if` statements, but then you build everything else yourself.
You would run tests one by one, carry on after a failure, run in parallel, time out a stuck test, and
print a clear report. A framework does all of that, the same way for the whole team.

### Simple explanation

```ts
import { expect, test } from '@playwright/test'; // the framework: Playwright Test

test('a standard user signs in and sees the products', async ({ page }) => {
  // declare a test
  await page.goto('https://www.saucedemo.com/');
  // …
  await expect(page.getByTestId('title')).toHaveText('Products'); // an assertion
});
```

`npx playwright test` is the runner: it finds every `*.spec.ts`, runs them in parallel, and writes a
report. `test` gives each test a fresh browser page (a **[fixture](../glossary.md#fixture)**: something a test needs, set up and
cleaned up for it).

### Analogy

A kitchen, not just a recipe. You could cook on a camping stove with one pan. A kitchen gives you an
oven with a timer, shelves where everything has its place, and a dishwasher for after each meal.

### Diagram

```mermaid
flowchart LR
  F["Spec files: test(...)"] --> R[Runner: find, order, run in parallel]
  R --> FX[Fixtures: set up, clean up]
  FX --> A[Assertions: expect]
  A --> REP[Reporters: list, HTML, JUnit, Allure]
```

### Real-world example

A team moved from hand-written scripts to a framework. Their 40-minute run took 8 minutes in
parallel, and a failure now came with a screenshot and the exact line.

### Enterprise and production example

Companies build their own **[automation](../glossary.md#automation) framework** on top of a test framework: shared page objects,
test data builders, configuration per environment, reporting to a dashboard. That layer is what
"framework design" interviews ask about.

### In this repository

[Playwright](../glossary.md#playwright) Test runs the [UI](../glossary.md#ui), [API](../glossary.md#api) and data suites; Vitest runs the [unit tests](../glossary.md#unit-test); k6 runs the load tests;
WebdriverIO with Appium runs the mobile tests. On top of Playwright Test,
[`packages/playwright-framework/src`](../../../packages/playwright-framework/src) adds fixtures, page
objects, flows and data: an automation framework. [Framework design](../03-framework-design.md)
explains it.

### When to use it and when not to

- Use a framework for any tests you will run more than once.
- A throwaway check of one [URL](../glossary.md#url) can be a one-line command; do not build a framework for it.

### Advantages and disadvantages

| Advantages                                         | Disadvantages                                |
| -------------------------------------------------- | -------------------------------------------- |
| Parallel runs, retries, timeouts, reports for free | Its rules and configuration to learn         |
| Everyone writes tests the same way                 | A home-made layer on top can grow too clever |

### Common mistakes

1. Building a big automation framework before writing ten real tests. Write tests first; extract
   what repeats.
2. Mixing frameworks for the same job (two UI runners) without a reason.

### Best practices

- Prefer what the test framework already gives (fixtures, projects, reporters) over custom code.
- Keep the automation layer thin and documented.

### Production recommendations

Pin the framework's version, upgrade on purpose with the changelog read, and run the suite in [CI](../glossary.md#ci) on
every [pull request](../glossary.md#pr). This [repository](../glossary.md#repository) pins versions in one catalog (`pnpm-workspace.yaml`).

### Told three ways

- **To a junior engineer:** the framework declares, runs, checks and reports tests for you.
- **To a senior engineer:** pick the test framework for the layer (unit, UI, load), then keep the
  in-house layer small: fixtures, page objects, data, config.
- **In an interview:** "A test framework gives a runner, assertions, fixtures and reporting. Here
  Playwright Test runs UI and API suites, Vitest the unit tests and k6 the load tests, with a thin
  layer of fixtures and page objects on top."

### Questions

- **Interview:** Test framework versus automation framework?
  <details><summary>Answer</summary>The test framework (Playwright Test) runs tests; the automation
  framework is the team's layer on top (page objects, data, config).</details>
- **Coding:** Open `packages/playwright-framework/src/fixtures` and name one fixture it adds.
- **Scenario:** A manager asks you to "build a framework" before any test exists. What do you say?
  <details><summary>Answer</summary>Write a few real tests on the plain test framework first, then
  extract what repeats.</details>

## Concept: ways of working (TDD, BDD, ATDD, shift-left and shift-right)

### What it is

- **TDD** (test-driven development): a developer writes a failing unit test, writes just enough code
  to pass it, then tidies the code: "red, green, refactor".
- **BDD** (behaviour-driven development): the team describes behaviour in examples everyone can read,
  often in **[Gherkin](../glossary.md#gherkin)** (`Given … When … Then …`), and those examples become tests.
- **ATDD** (acceptance test-driven development): the team agrees the acceptance tests for a story
  before it is built; the story is done when they pass.
- **Shift-left:** test earlier (review requirements, test in the developer's branch).
  **Shift-right:** keep testing after release (monitoring, canary releases, checks in [production](../glossary.md#production)).

### Why we need it

They decide **when** tests are written and **who** writes them. Tests written first shape the design
and catch misunderstandings before code exists; checks after release catch what no test predicted.

### Simple explanation

```gherkin
Feature: Sort products by price
  Scenario: Sort by price, low to high
    Given I am logged in on the products page
    When I sort the products by price, low to high
    Then the prices are shown from lowest to highest
```

That is BDD: a product owner can read and agree it. In TDD a developer would first write a unit test
such as `expect(sortByPrice([3, 1, 2])).toEqual([1, 2, 3])`, watch it fail, then write `sortByPrice`.

### Analogy

TDD is drawing the outline before you colour it in. BDD is the whole family agreeing the menu before
anyone cooks. Shift-left is tasting the sauce while it cooks; shift-right is asking the guests how the
meal was.

### Diagram

```mermaid
flowchart LR
  subgraph TDD
    R1[Red: a failing test] --> G1[Green: just enough code] --> RF[Refactor] --> R1
  end
  subgraph BDD and ATDD
    E[Examples agreed with the team] --> A[Automated acceptance tests] --> D[Done when they pass]
  end
```

### Real-world example

A bank's team holds a "three amigos" meeting (a product owner, a developer and a tester) for each
story and writes its examples in Gherkin. Arguments about what "transfer limit" means happen there,
not after release.

### Enterprise and production example

Shift-left in large companies means static analysis and unit tests on every [commit](../glossary.md#commit) and testers in
refinement meetings. Shift-right means feature flags, canary releases to a few per cent of users,
synthetic checks that sign in to production every few minutes, and alerts.

### In this repository

[`docs/examples/sort-products.feature`](../../examples/sort-products.feature) is a story in Gherkin;
`pnpm aiqa orchestrate --story docs/examples/sort-products.feature` plans tests from it (it is not run
by Cucumber here). The unit tests beside the code (`packages/*/tests`, Vitest) are where TDD happens.
Shift-right: [`tests/synthetic/storefront-probe.spec.ts`](../../../packages/playwright-framework/tests/synthetic/storefront-probe.spec.ts)
is synthetic monitoring: a shopper's short journey run on a schedule against the live site, with a
time budget per step.

### When to use it and when not to

- TDD for logic with rules and edge cases (prices, validation, parsers).
- BDD or ATDD when business people must agree the behaviour, and will read the examples.
- Do not write Gherkin nobody outside the test team reads; it is then just a slower way to write tests.

### Advantages and disadvantages

| Advantages                                                                   | Disadvantages                                |
| ---------------------------------------------------------------------------- | -------------------------------------------- |
| TDD: small, tested, well-designed code                                       | TDD: slow at first; hard for UI code         |
| BDD/ATDD: shared understanding, living documentation                         | BDD: an extra layer (steps) to maintain      |
| Shift-left/right: [bugs](../glossary.md#bug) found sooner, and after release | Needs tooling and people's time at both ends |

### Common mistakes

1. Calling any test with `Given/When/Then` "BDD". BDD is the conversation; Gherkin is only a format.
2. Writing UI-level Gherkin steps ("click the blue button") instead of behaviour ("sort by price").

### Best practices

- Write Gherkin in the user's words, one behaviour per scenario.
- In TDD, keep the cycle short: minutes, not hours.

### Production recommendations

Combine both ends: gates before merge (unit, API, [smoke](../glossary.md#smoke-test)) and checks after release (synthetic
monitoring, error rates, alerts), with a fast way to roll back.

### Told three ways

- **To a junior engineer:** TDD: test first, then code. BDD: describe behaviour in examples. Shift-left:
  earlier; shift-right: after release.
- **To a senior engineer:** choose by audience and risk: TDD for logic, ATDD for acceptance, BDD only
  where the business reads it; shift-right needs observability.
- **In an interview:** "TDD is red, green, refactor for units; BDD agrees behaviour as examples, often
  Gherkin; ATDD agrees acceptance tests before building. Here a Gherkin story drives the test planner,
  unit tests sit beside the code, and synthetic checks cover the shift-right side."

### Questions

- **Interview:** BDD versus ATDD?
  <details><summary>Answer</summary>Both agree examples before building; BDD focuses on describing
  behaviour in a shared language, ATDD on the acceptance tests that decide "done".</details>
- **Coding:** Write a Gherkin scenario for "a locked-out user is told why".
- **Scenario:** Nobody but testers reads your feature files. What do you suggest?
  <details><summary>Answer</summary>Drop the Gherkin layer and write plain, well-titled tests, or
  start reviewing the scenarios with the product owner.</details>

## Concept: ways of structuring tests

### What it is

How test code is organised:

- **Data-driven:** one test, run once per row of data (a table, [CSV](../glossary.md#csv) or [JSON](../glossary.md#json) file).
- **Keyword-driven:** tests written as a list of keywords ("Open Login", "Sign In As standard_user"),
  each implemented once in code. Robot Framework works this way.
- **Hybrid:** a mix, usually keywords or page objects fed with data.
- **Page object model (POM):** one class per page, holding its [locators](../glossary.md#locator) and user actions; tests call
  the class, never raw selectors.
- **Screenplay:** **actors** with **abilities** perform **tasks** and ask **questions**; it scales
  better than page objects when journeys cross many pages.

### Why we need it

Without structure, every test repeats every selector. When the login button changes, you edit 200
tests. With structure you edit one place, and tests read like what a user does.

### Simple explanation

```ts
// Page object: the page's parts and actions live in one class.
await loginPage.login('standard_user');

// Data-driven: the same steps for each row.
for (const row of [
  { user: 'standard_user', sees: 'Products' },
  { user: 'locked_out_user', sees: 'locked out' },
]) {
  test(`${row.user} sees ${row.sees}`, async ({ loginPage }) => {
    /* … */
  });
}

// Screenplay: who does what.
await shopper.attemptsTo(Login.as('standard_user'), AddToCart.item('Sauce Labs Backpack'));
```

### Analogy

A page object is a remote control: you press "volume up" without knowing the circuits. Data-driven is a
mail merge: one letter, many addresses. Keyword-driven is a phrasebook: fixed phrases you combine.
Screenplay is a film script: characters, what they can do, and the scenes they play.

### Diagram

```mermaid
flowchart TB
  T[Test: a user signs in] --> PO[LoginPage.login]
  PO --> L1[username locator]
  PO --> L2[password locator]
  PO --> L3[Login button locator]
  D[(logins.csv)] -->|one run per row| T
```

### Real-world example

A retailer's checkout suite uses page objects for each step and a data file of 30 card types. A
change to the payment page means editing one class; a new card type means adding one row.

### Enterprise and production example

Large suites combine patterns: page objects and components for screens, flows for common journeys,
API calls ("app actions") to set up state fast, and data builders for test data. The team writes down
which pattern goes where, so everyone follows the same rules.

### In this repository

- Page objects: [`login.page.ts`](../../../packages/playwright-framework/src/pages/saucedemo/login.page.ts)
  and the other pages in `src/pages/saucedemo`; flows in `src/flows`; components in `src/components`.
- Data-driven: [`tests/data/logins.csv`](../../../packages/playwright-framework/tests/data/logins.csv),
  used by `tests/journeys/data-files.spec.ts`.
- Screenplay and app actions: [`tests/patterns/cart.patterns.spec.ts`](../../../packages/playwright-framework/tests/patterns/cart.patterns.spec.ts)
  does one task three ways; [ADR 0018](../../adr/0018-page-objects-app-actions-screenplay.md) says
  which the repository uses where, and why.

### When to use it and when not to

- Page objects for any UI suite beyond a handful of tests.
- Data-driven when the steps are the same and only the inputs and outcomes change.
- Keyword-driven when non-programmers write tests from a fixed vocabulary.
- Screenplay when journeys are long and cross many pages; it is overkill for a small suite.

### Advantages and disadvantages

| Pattern        | Advantages                              | Disadvantages                            |
| -------------- | --------------------------------------- | ---------------------------------------- |
| Page object    | One place per page; readable tests      | Classes grow large on complex pages      |
| Data-driven    | Many cases, one test                    | A failing row needs a clear name to find |
| Keyword-driven | Readable by non-programmers             | Keywords to design and maintain          |
| Screenplay     | Scales to long journeys; reusable tasks | More concepts to learn                   |

### Common mistakes

1. Assertions about business results inside page objects; keep checks in tests.
2. Data-driven tests whose rows have no names, so a failure says "row 7".
3. A "god" page object with every locator of the whole app.

### Best practices

- Name page object methods for what the user means (`addToCart(item)`), not the click (`clickButton3`).
- Give every data row a case name, as `logins.csv` does in its first column.

### Production recommendations

Write the pattern rules down (this repository's `AGENTS.md` does) and check them in review and lint,
so a suite of thousands of tests stays consistent.

### Told three ways

- **To a junior engineer:** put each page's locators and actions in a class; feed tests from data when
  only the inputs change.
- **To a senior engineer:** page objects and components for screens, flows for journeys, app actions
  for set-up, screenplay where journeys sprawl; document the boundaries.
- **In an interview:** "I use page objects with intent-named methods, data-driven tests for input
  variations, and app actions for fast set-up. In this repository one spec does the same cart task
  with page objects, app actions and screenplay, and an [ADR](../glossary.md#adr) explains when each is used."

### Questions

- **Interview:** Why keep assertions out of page objects?
  <details><summary>Answer</summary>A page object describes the page; the test decides what is
  right. Mixing them hides the checks and makes the objects harder to reuse.</details>
- **Coding:** Add a row to `logins.csv` for `problem_user`. What outcome would you expect?
- **Scenario:** The login button's text changes from "Login" to "Sign in". How many files change?
  <details><summary>Answer</summary>With page objects, one: `login.page.ts`.</details>

## Concept: the test pyramid and the trophy

### What it is

Two pictures of **how many** tests of each kind a team should have. The **pyramid**: many fast unit
tests at the bottom, fewer integration and API tests in the middle, few slow [end-to-end](../glossary.md#e2e) (E2E) UI tests
at the top. The **trophy**: most effort on integration tests, with static checks (types, lint) at the
base, and fewer unit and E2E tests.

### Why we need it

E2E tests are slow and break for many reasons; unit tests are fast but miss how parts fit. Without a
plan, teams end up with an "ice-cream cone": hundreds of slow UI tests and almost nothing below.

### Simple explanation

Check a price rule in a unit test (milliseconds). Check the API that uses it in an API test (tens of
milliseconds). Check once in the UI that a customer sees the price (seconds). Do not check every
price rule through the browser.

### Analogy

Checking a car: test each part on the bench (unit), the engine on a stand (integration), and take
the whole car for one drive (E2E). You do not find a faulty spark plug by driving 500 km.

### Diagram

```mermaid
flowchart TB
  E2E["E2E / UI: few, slow, realistic"]
  API["API and integration: some"]
  U["Unit: many, fast"]
  S["Static: types and lint (the trophy's base)"]
  E2E --- API --- U --- S
```

### Real-world example

A team's 3-hour UI suite was replaced by unit and API tests for the rules plus 40 UI journeys; the
run dropped to 15 minutes and [flaky](../glossary.md#flaky-test) failures fell sharply.

### Enterprise and production example

Teams track the mix: how many tests at each level and how long each level takes. Contract tests
(checking two services agree on their API) replace many slow end-to-end tests between services.

### In this repository

All levels exist: types and lint (`pnpm typecheck`, `pnpm lint`), unit tests (`pnpm test:unit`, about
2 seconds), API specs (`pnpm test:api`), contract tests (`pnpm test:contract`), data and messaging
suites, and UI journeys. [`docs/testing-pyramid.md`](../../testing-pyramid.md) shows the layers of
the platform's own tests and what each proves; [the test strategy](../../test-strategy.md) covers the
suites run against the demo apps.

### When to use it and when not to

- Use the pyramid or trophy to decide where a new check belongs: as low as it can be while still
  catching the bug.
- Do not treat the shape as a quota; a UI-heavy product may need more UI tests than the picture shows.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                    |
| --------------------------------------------- | ------------------------------------------------ |
| Fast feedback; fewer flaky tests              | Lower-level tests can miss what users really see |
| A shared vocabulary for test strategy debates | Pyramid versus trophy arguments can become dogma |

### Common mistakes

1. Testing every form rule through the browser.
2. Mocking so much in unit tests that they pass while the real parts do not fit together.

### Best practices

- For each bug, ask: "what is the lowest-level test that would have caught it?" Add that one.
- Keep a small set of E2E journeys for the paths that make money.

### Production recommendations

Measure the run time and flakiness per level. Fail the build on the fast levels first, so a developer
learns about a broken rule in seconds, not after the UI suite.

### Told three ways

- **To a junior engineer:** many small fast tests, fewer big slow ones.
- **To a senior engineer:** push each check to the lowest level that catches its risk; use contracts
  between services; keep E2E for critical journeys.
- **In an interview:** "I aim for a pyramid or trophy shape: static checks and unit tests for rules,
  API and contract tests for integration, and a few E2E journeys. This repository has every level,
  from a two-second unit suite to UI journeys, and documents the mix."

### Questions

- **Interview:** What is the ice-cream cone anti-pattern?
  <details><summary>Answer</summary>Mostly slow UI tests and few lower-level ones: slow, flaky
  feedback.</details>
- **Coding:** Run `pnpm test:unit` and `pnpm test:smoke`. Compare the times.
- **Scenario:** A tax rule bug reached production. Which test would have caught it cheapest?
  <details><summary>Answer</summary>A unit test of the tax rule, plus an API test of the endpoint
  that applies it.</details>

## Concept: choosing a framework

### What it is

Choosing the tool for a kind of testing. You choose by what it must test (web, API, mobile, load) and
the language the team writes. You also weigh the browsers and devices it must cover, and how it fits CI.

### Why we need it

Every tool is good at something and poor at something else. A wrong pick costs months: tests in a
language nobody knows, or a tool that cannot reach the part that matters.

### Simple explanation

Answer four questions: **what** am I testing? **who** writes the tests, in which language? **where**
must it run (browsers, phones, CI)? **what does the team already use**? Then use the table below.

### Analogy

Choosing a vehicle: a bicycle for the park, a van to move house, a lorry for freight. "Which is best?"
has no answer until you say what you are carrying.

### Diagram

```mermaid
flowchart TB
  Q{What are you testing?}
  Q -- web UI --> W[Playwright, Cypress, Selenium, WebdriverIO]
  Q -- API --> A[Playwright API, REST Assured, Karate, Postman]
  Q -- mobile --> M[Appium, Espresso, XCUITest, Detox]
  Q -- load --> L[k6, JMeter, Gatling, Locust]
  Q -- units --> U[Vitest, Jest, Mocha, JUnit, TestNG, pytest]
```

### Real-world example

A Java shop with Selenium suites adds [REST](../glossary.md#rest) Assured for its APIs, because the team already writes Java.
It picks k6 for load tests, because its scripts are plain [JavaScript](../glossary.md#javascript) that developers can read.

### Enterprise and production example

Enterprises often run several, one per layer, each chosen once and written down in a decision record.
When one is replaced, there is a migration plan; this repository has one for Selenium to Playwright.

### In this repository

The choices and their reasons are recorded in [`docs/adr`](../../adr). The repository uses Playwright
(UI and API), Vitest (unit), k6 (load), WebdriverIO with Appium (mobile) and Pact (contracts).
[Migrating from Selenium](../../migration-from-selenium.md) maps Selenium habits to Playwright.

### When to use it and when not to

The main frameworks, and when each is a good pick:

| Tool            | Kind                  | Languages                                                               | Pick it when                                                                                           |
| --------------- | --------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Selenium        | Web UI                | Java, Python, C#, JS, Ruby                                              | Many languages or an existing grid; the [W3C](../glossary.md#w3c) WebDriver standard matters           |
| Cypress         | Web UI                | JS, [TS](../glossary.md#typescript)                                     | A front-end team wants fast, in-browser feedback on its own app                                        |
| WebdriverIO     | Web and mobile        | JS, TS                                                                  | One JS runner for browsers and, with Appium, phones                                                    |
| Puppeteer       | Browser control       | JS, TS                                                                  | Scripting Chrome (or Firefox) for scraping, PDFs, screenshots; it is not a test runner                 |
| Playwright      | Web UI and API        | JS, TS, Python, Java, .NET                                              | Cross-browser (Chromium, Firefox, WebKit), auto-waiting, [traces](../glossary.md#trace), parallel runs |
| TestCafe        | Web UI                | JS, TS                                                                  | No WebDriver or browser plug-ins; simple set-up                                                        |
| Robot Framework | Keyword-driven        | Python (keywords in plain text)                                         | Non-programmers write tests from keywords; many libraries                                              |
| Cucumber        | BDD layer             | Java, JS, Ruby and more                                                 | Business people read and agree Gherkin scenarios                                                       |
| Jest            | Unit                  | JS, TS                                                                  | React and Node projects already set up for it                                                          |
| Mocha           | Unit                  | JS, TS                                                                  | A minimal runner you combine with your own assertion library (Chai)                                    |
| Vitest          | Unit                  | JS, TS                                                                  | Fast unit tests with a Jest-like API, especially in Vite or TypeScript projects                        |
| JUnit           | Unit                  | Java, Kotlin                                                            | The standard for Java and the base of most Java test tools                                             |
| TestNG          | Unit and integration  | Java                                                                    | Java suites that need groups, dependencies and data providers                                          |
| pytest          | Unit to E2E           | Python                                                                  | Python teams: fixtures, plugins, readable asserts                                                      |
| REST Assured    | API                   | Java                                                                    | API tests in a Java codebase, with a fluent given/when/then style                                      |
| Karate          | API (and more)        | Gherkin-like [DSL](../glossary.md#dsl) on the [JVM](../glossary.md#jvm) | API tests readable without Java, with built-in assertions                                              |
| Postman         | API                   | JavaScript (test scripts)                                               | Exploring APIs and sharing collections; Newman runs them in CI                                         |
| Appium          | Mobile                | Any WebDriver client                                                    | Cross-platform iOS and Android tests from one codebase                                                 |
| Espresso        | Mobile (Android)      | Kotlin, Java                                                            | Fast, reliable Android tests written by the app's developers                                           |
| XCUITest        | Mobile (iOS)          | Swift, Objective-C                                                      | iOS UI tests inside Xcode, by the app's developers                                                     |
| Detox           | Mobile (React Native) | JS, TS                                                                  | Gray-box E2E for React Native apps, synchronised with the app                                          |
| k6              | Load                  | JavaScript                                                              | Load tests as code, in CI, with thresholds                                                             |
| JMeter          | Load                  | [GUI](../glossary.md#gui) and [XML](../glossary.md#xml) plans (Java)    | Many protocols, a large plugin ecosystem, teams that prefer a GUI                                      |
| Gatling         | Load                  | Scala, Java, Kotlin, JS                                                 | High load from little hardware, load tests as code                                                     |
| Locust          | Load                  | Python                                                                  | Python teams writing user behaviour as code                                                            |

Do not pick a tool only because it is popular this year: pick for the question you must answer.

### Advantages and disadvantages

| Advantages of choosing deliberately              | Disadvantages                                        |
| ------------------------------------------------ | ---------------------------------------------------- |
| The tool fits the job and the team               | A short trial (a spike) costs a few days up front    |
| The reasons are written down for the next person | Several tools mean several things to keep up to date |

### Common mistakes

1. Choosing by a blog post's ranking instead of a one-week trial on your own app.
2. One tool for everything: load testing with a UI tool, or UI testing with a load tool.

### Best practices

- Try the two strongest candidates on one real journey of your own app.
- Record the decision and its trade-offs in an ADR (architecture decision record).

### Production recommendations

Check a tool's licence, maintenance activity and CI support before adopting it, and plan how you
would leave it. This repository checks every dependency's licence (`pnpm security:licences`).

### Told three ways

- **To a junior engineer:** ask what you test, in which language, where it runs, and what the team
  knows; then pick from the table.
- **To a senior engineer:** choose per layer by risk and skills, trial on your own app, record an ADR,
  and plan the exit.
- **In an interview:** "I choose by layer and team: Playwright for cross-browser UI and API, Vitest for
  units, k6 for load, Appium for mobile, as this repository does. I record each choice in an ADR,
  with what was rejected."

### Questions

- **Interview:** Playwright or Cypress for a new project?
  <details><summary>Answer</summary>It depends: Playwright for several browsers, tabs, origins and
  languages; Cypress for a JS front-end team testing its own app in one tab. Trial both on a real journey.</details>
- **Coding:** Find the ADR in `docs/adr` that explains a tool choice, and list the alternatives it rejected.
- **Scenario:** Your Android developers write Kotlin. Appium or Espresso?
  <details><summary>Answer</summary>Espresso for their own fast UI tests; Appium if testers need
  one suite for Android and iOS.</details>

## Exercises

1. Write one test idea three ways: as a unit test, as an API test and as a UI test. Which is cheapest?
2. Turn `logins.csv`'s four rows into four Gherkin scenarios.

## Hands-on lab

Run the patterns spec: `pnpm --filter @aiqa/playwright-framework exec playwright test tests/patterns`.
Read the three tests side by side and write, for each, one thing it does better than the others.
Then read [one login test in five styles](../../../packages/examples/styles/login/README.md) and run
it with `pnpm test:labs`.

## Mini project

Pick a framework you do not know from the table, install it in an empty folder, and write the
SauceDemo login test in it. Write half a page comparing it with Playwright.

## Quiz

1. Red, green, refactor is which practice? <details><summary>Answer</summary>TDD.</details>
2. What is a page object? <details><summary>Answer</summary>A class with one page's locators and user actions.</details>
3. Most tests at which pyramid level? <details><summary>Answer</summary>Unit.</details>

## Flashcards

| Front          | Back                                               |
| -------------- | -------------------------------------------------- |
| Test framework | Runner, assertions, fixtures, reports              |
| BDD            | Behaviour agreed as examples, often in Gherkin     |
| Data-driven    | One test, many rows of data                        |
| Screenplay     | Actors with abilities perform tasks, ask questions |
| Test pyramid   | Many unit, some API, few E2E                       |

## Summary

A framework runs, checks and reports tests; your layer on top should stay thin. Ways of working
decide when tests are written; patterns decide how they are organised; the pyramid decides how many
of each. Choose tools per layer, by the job and the team.

## Revision

In a week, draw the pyramid from memory with one example from this repository on each level.

## See also

- [One login test in five styles](../../../packages/examples/styles/login/README.md): plain, page object,
  BDD, data-driven and keyword-driven, side by side.
- [Framework design](../03-framework-design.md); [ADR 0018](../../adr/0018-page-objects-app-actions-screenplay.md).
- [The testing pyramid](../../testing-pyramid.md); [migrating from Selenium](../../migration-from-selenium.md).
