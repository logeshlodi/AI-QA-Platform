# Playwright 3: fixtures, page objects and signing in

Chapter-template: v1

## About this chapter

- **Read time:** 45 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Playwright 2: the runner](02-the-runner.md); classes from
  [TypeScript from zero](../../level-0/09-typescript-from-zero.md)
- **Learning objectives:** by the end you can
  - write [fixtures](../../glossary.md#fixture) with the right scope, including options and automatic fixtures;
  - build [page objects](../../glossary.md#page-object), components and flows, and hand them to tests as fixtures;
  - sign in once and reuse the session with storage state, for one role or several.

## Concept: fixtures

### What it is

A fixture is something a test needs, prepared for it and cleaned up after it. `page`, `context` and
`request` are [Playwright](../../glossary.md#playwright)'s own. You can add your own with `test.extend`: a page object, a test user,
an [API](../../glossary.md#api) client, a database connection.

### Why we need it

Without fixtures, every test repeats its set-up and its clean-up, and forgets the clean-up when it
fails halfway. Fixtures put both in one place. They run only when a test asks for them, and they show
in the [trace](../../glossary.md#trace).

### Simple explanation

```ts
import { test as base } from '@playwright/test';

export const test = base.extend<{ loginPage: LoginPage }>({
  // Created only for tests that name it; `use` hands it over; code after `use` is the clean-up.
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
});

test('a locked-out user is told why', async ({ loginPage }) => {
  /* … */
});
```

A fixture can be:

- **test-scoped** (the default): new for every test;
- **worker-scoped** (`{ scope: 'worker' }`): created once per worker process and shared, for slow things
  such as reading settings or signing in;
- **automatic** (`{ auto: true }`): runs for every test without being asked for;
- an **option** (`{ option: true }`): a value a spec sets with `test.use({ … })`.

### Analogy

A hotel room. You ask for a room (name the fixture), and it is ready when you arrive (set-up). It is
cleaned after you leave (teardown), whether you checked out politely or left in a hurry (the test
failed). The lobby is shared by everyone in the building (worker scope).

### Diagram

```mermaid
sequenceDiagram
  participant Runner
  participant Fixture as loginPage fixture
  participant Test
  Runner->>Fixture: set up (new LoginPage(page))
  Fixture->>Test: use(loginPage)
  Test-->>Fixture: test ends (pass or fail)
  Fixture->>Runner: clean up (code after use)
```

### Real-world example

A banking suite needs a fresh customer with an account in every test. A fixture creates the customer
through the API, hands it to the test, and deletes it afterwards. No test leaves data behind, even
when it fails.

### Enterprise and production example

Frameworks use fixtures as their dependency-injection container: page objects, API clients, data
builders, loggers and feature flags all come in as fixtures. Separate fixture sets are combined with
`mergeTests`, so teams can own their own parts.

### In this repository

[`packages/playwright-framework/src/fixtures/index.ts`](../../../../packages/playwright-framework/src/fixtures/index.ts)
says it plainly: "Fixtures are this framework's dependency injection container."

- `env` and `targetStatus` are **worker** fixtures: settings and health results read once.
- `targetGuard` is **automatic**: it skips a test (not fails it) when its demo site failed the health check.
- `targetName` and `healMode` are **options** a spec sets with `test.use`.
- Page objects and flows are test fixtures (`loginPage`, `inventoryPage`, `loginFlow` …).
- `mergeTests(healing, pages, checks, roles)` builds the one `test` that every spec imports.

`AGENTS.md` requires specs to import `test` and `expect` from `src/fixtures`, never from
`@playwright/test`, so every spec gets these.

### When to use it and when not to

- Use a fixture for anything a test needs that has set-up or clean-up.
- Use worker scope only for things that are safe to share: read-only data, a signed-in session file.
- Do not hide [assertions](../../glossary.md#assertion) in fixtures; a fixture prepares, the test checks.

### Advantages and disadvantages

| Advantages                                   | Disadvantages                                            |
| -------------------------------------------- | -------------------------------------------------------- |
| Set-up and clean-up in one place, always run | Too many layers of fixtures are hard to follow           |
| Lazy: only what a test names is created      | Worker-scoped state can leak between tests if it changes |
| Visible in traces and reports                | Typing the generics takes practice                       |

### Common mistakes

1. `beforeEach` hooks that create everything for every test, used or not.
2. A worker fixture that holds something a test changes, such as a cart: tests start to depend on
   each other.
3. Forgetting `await use(…)`: the fixture never hands anything over.

### Best practices

- One responsibility per fixture; compose them.
- Name fixtures for what they give (`signedInPage`), not how they work.
- Put clean-up after `use`, so it runs even when the test fails.

### Production recommendations

Keep one exported `test` per package, built with `mergeTests`, and forbid importing
`@playwright/test` in specs with a lint rule or review rule, as this [repository](../../glossary.md#repository) does.

### Told three ways

- **To a junior engineer:** ask for what you need by name in the test's arguments; the fixture makes it
  and cleans it up.
- **To a senior engineer:** fixtures are lazy, scoped dependency injection with guaranteed teardown;
  compose sets with `mergeTests` and keep shared state read-only.
- **In an interview:** "Fixtures prepare and clean up what a test needs. I use test scope by default,
  worker scope for read-only or expensive things, auto fixtures for cross-cutting checks, and options
  for per-spec settings. Here mergeTests builds the one test every spec imports."

### Questions

- **Interview:** Fixture or `beforeEach`?
  <details><summary>Answer</summary>A fixture: it runs only when needed, scopes cleanly, always tears
  down, and shows in traces. `beforeEach` runs for every test in the block.</details>
- **Coding:** Write a fixture `apiUser` that creates a user before the test and deletes it after.
  <details><summary>Answer</summary>`apiUser: async ({ request }, use) => { const u = await createUser(request); await use(u); await deleteUser(request, u.id); }`</details>
- **Scenario:** Tests pass alone and fail together. What do you suspect in the fixtures?
  <details><summary>Answer</summary>A worker-scoped fixture holding state that tests change.</details>

## Concept: page objects, components and flows

### What it is

A **page object** is a class for one page: its [locators](../../glossary.md#locator) and the actions a user takes there. A
**component** is the same for a part repeated across pages, such as a header or a product card. A
**flow** joins page objects into a journey, such as "sign in as this user" or "check out".

### Why we need it

Tests then say what the user does, not how the page is built. When the page changes, one class
changes and the tests stay the same.

### Simple explanation

```ts
export abstract class BasePage {
  constructor(protected readonly page: Page) {}
  protected abstract readonly path: string;
  async goto(): Promise<void> {
    await this.page.goto(this.path);
  }
}

export class LoginPage extends BasePage {
  protected readonly path = '/';
  readonly error = this.page.getByTestId('error').describe('Login error banner');
  async login(username: string, password: string): Promise<void> {
    /* fill, fill, click */
  }
}
```

The test then reads: `await loginFlow.loginAs('lockedOut'); await expect(loginPage.error).toContainText('locked out');`

### Analogy

A restaurant menu. You order "the soup" (call `addToCart`), not "open the second fridge, take the
blue pot, heat it to 80 degrees". The kitchen (the page object) knows how; the menu stays the same
when the kitchen is rearranged.

### Diagram

```mermaid
flowchart TB
  Spec[Spec: what the user does and sees] --> Flow[LoginFlow / CheckoutFlow]
  Flow --> PO[LoginPage, InventoryPage, CartPage, CheckoutPage]
  PO --> C[Components: header, product card]
  PO --> B[BasePage: goto]
  Spec -->|asserts on| PO
```

### Real-world example

A travel site's search form is used on four pages. As a component, it is written once; when the date
picker changes, one file is updated and all four pages' tests keep working.

### Enterprise and production example

Big suites register page objects as fixtures, generate a page object's skeleton from the live page,
and review that page objects never assert business outcomes. Other patterns sit beside them: app
actions to set state quickly, and [screenplay](../../glossary.md#screenplay) for very long journeys.

### In this repository

- [`src/pages/base.page.ts`](../../../../packages/playwright-framework/src/pages/base.page.ts) is the base:
  it states the rule that a page object "never asserts a business outcome".
- `src/pages/saucedemo/` holds the pages, `src/components/` the header and product card, and
  `src/flows/` `LoginFlow` and `CheckoutFlow`.
- All of them are fixtures, so a spec writes `async ({ loginFlow, inventoryPage }) => …`.
- [ADR 0018](../../../adr/0018-page-objects-app-actions-screenplay.md) explains when page objects, app
  actions and screenplay are each used.

### When to use it and when not to

- Page objects for every page a suite touches more than once.
- A flow when several specs need the same multi-page journey as set-up.
- Not for one-off scripts, and not to hold test data or credentials.

### Advantages and disadvantages

| Advantages                          | Disadvantages                                    |
| ----------------------------------- | ------------------------------------------------ |
| One place to change per page        | A page object can grow into a huge class         |
| Tests read as user intent           | An extra layer to read when debugging            |
| Reusable through fixtures and flows | Badly named methods hide what a test really does |

### Common mistakes

1. `expect` inside a page object method, so a business check is hidden from the test.
2. Methods named for clicks (`clickButton3`) instead of intent (`addToCart('Backpack')`).
3. Returning raw element handles instead of locators.

### Best practices

- Locators as `readonly` fields with `.describe()`; actions as intent-named methods.
- Components for repeated parts; flows for repeated journeys.
- "The page has loaded" is the one check a page object may own.

### Production recommendations

Make the rules part of review and of the coding standards (`AGENTS.md` and the
`playwright-spec-review` skill here), and generate new page objects from a template so they start
right.

### Told three ways

- **To a junior engineer:** one class per page holds its locators and actions; tests call the class.
- **To a senior engineer:** page objects, components and flows layered under fixtures; no business
  assertions inside; app actions for set-up.
- **In an interview:** "I build page objects on a BasePage, with described locators and intent-named
  methods, components for repeated parts and flows for journeys, all injected as fixtures. They never
  assert outcomes; specs do. [ADR](../../glossary.md#adr) 0018 here explains when app actions or screenplay are used instead."

### Questions

- **Interview:** What is the difference between a page object and a flow?
  <details><summary>Answer</summary>A page object is one page; a flow combines several page objects
  into a journey.</details>
- **Coding:** Add `removeFromCart(name)` to an inventory page object.
  <details><summary>Answer</summary>Find the card by name with `filter({ hasText: name })`, then click
  its "Remove" button by role.</details>
- **Scenario:** A page object has 80 locators. What do you do?
  <details><summary>Answer</summary>Split repeated parts into components and the page into smaller
  page objects.</details>

## Concept: signing in once, with storage state

### What it is

**Storage state** is a browser's cookies and local storage saved to a file. A test that loads the
file starts already signed in. Playwright saves it with `context.storageState({ path })` and loads it
with `test.use({ storageState: path })`.

### Why we need it

Signing in through the screen takes seconds. In 500 tests it takes many minutes, and every login
glitch fails tests that have nothing to do with login. Sign in once, test the login screen in its own
tests, and start everything else signed in.

### Simple explanation

A set-up project signs in and saves the file:

```ts
setup('save a logged-in session', async ({ page }) => {
  await new LoginPage(page).goto();
  await new LoginPage(page).login('standard_user', password);
  await expect(page).toHaveURL(/inventory\.html/);
  await page.context().storageState({ path: SAUCE_AUTH_FILE });
});
```

Specs then use it: `test.use({ storageState: SAUCE_AUTH_FILE })`. For several roles, save one file
per role. When the app has an API to sign in, saving the session from an API call is faster still.

### Analogy

A day pass at a theme park. You queue at the gate once, get a wristband, and walk onto every ride
without queueing at the gate again.

### Diagram

```mermaid
sequenceDiagram
  participant Setup as auth set-up project
  participant File as session file (.auth)
  participant Tests as specs
  Setup->>Setup: sign in through the UI once
  Setup->>File: storageState({ path })
  Tests->>File: test.use({ storageState })
  Tests->>Tests: start on /inventory.html, signed in
```

### Real-world example

An admin portal's suite signs in as "admin", "editor" and "viewer" once each, saves three files, and
runs each role's tests from its file. The run time falls by a third, and login [bugs](../../glossary.md#bug) fail only the
login tests.

### Enterprise and production example

Session files are short-lived secrets: they are written to an ignored folder, never committed, and
recreated each run. Some teams create the session from a token API instead of the [UI](../../glossary.md#ui), and keep a
single UI login test as the check that real users can still sign in.

### In this repository

- [`tests/setup/auth.setup.ts`](../../../../packages/playwright-framework/tests/setup/auth.setup.ts) signs
  in once and saves `SAUCE_AUTH_FILE`; the `auth` project runs it before the browser projects.
- [`tests/features/auth-storage-state.spec.ts`](../../../../packages/playwright-framework/tests/features/auth-storage-state.spec.ts)
  starts from that file, and also shows setting the session cookie directly.
- The `roles` fixture signs each role in once per worker and gives a test a `signedInPage` for the role
  it asks for with `test.use({ role: 'problem' })`.

### When to use it and when not to

- Use it for every test that needs "a signed-in user" but is not about signing in.
- Do not use it in the login tests themselves.
- Do not share one session between tests that change the user's data at the same time; use a role or
  a user per worker.

### Advantages and disadvantages

| Advantages                             | Disadvantages                                       |
| -------------------------------------- | --------------------------------------------------- |
| Much faster suites                     | Sessions expire; very long runs may need a refresh  |
| Login failures stay in the login tests | The file holds a live session: treat it as a secret |

### Common mistakes

1. Committing the session file to [Git](../../glossary.md#git).
2. All parallel tests using one account and changing its cart, so they collide.
3. Saving the state before the sign-in has finished; wait for the signed-in page first.

### Best practices

- Wait for a signed-in signal (`toHaveURL`, a heading) before saving.
- One file per role, and per worker if tests change the account.
- Keep at least one real UI login test.

### Production recommendations

Write session files under the test output folder, ignore it in Git, and regenerate them every run. In
[CI](../../glossary.md#ci), sign in with test accounts whose passwords come from secrets.

### Told three ways

- **To a junior engineer:** sign in once in a set-up project, save the session, and start other tests
  from it.
- **To a senior engineer:** storage state per role, per worker when tests mutate the account; prefer
  API sign-in for speed and keep one UI login test.
- **In an interview:** "A set-up project signs in once and saves storage state; specs load it, so login
  costs once. Here a roles fixture signs in each role once per worker and gives tests a signedInPage."

### Questions

- **Interview:** Why not log in through the UI in every test?
  <details><summary>Answer</summary>It is slow, and a login problem then fails every test instead of
  only the login tests.</details>
- **Coding:** Start a spec signed in from `auth/admin.json`.
  <details><summary>Answer</summary>`test.use({ storageState: 'auth/admin.json' });`</details>
- **Scenario:** Signed-in tests fail at random with an empty cart where items were expected. Why?
  <details><summary>Answer</summary>Parallel tests share one account and change its cart. Use a user
  per worker.</details>

## Exercises

1. List the fixtures a [smoke test](../../glossary.md#smoke-test) here receives, and which are test, worker or automatic.
2. Write a component class for SauceDemo's header with the cart badge and the menu button.

## Hands-on lab

Do [lab 05, shared state](../../../../packages/examples/labs/05-shared-state) (`pnpm lab 05`): two tests that
share data through a module variable. Then read the `roles` fixture and explain how it avoids the
same problem.

## Mini project

Write a fixture `cartWithTwoItems` that signs in (from storage state), adds two products and hands
over the cart page. Use it in two tests that each check something different.

## Quiz

1. What runs after `await use(…)` in a fixture? <details><summary>Answer</summary>Its clean-up.</details>
2. May a page object assert a business outcome? <details><summary>Answer</summary>No; only that the page has loaded.</details>
3. Where is storage state saved from? <details><summary>Answer</summary>`context.storageState({ path })`, usually in a set-up project.</details>

## Flashcards

| Front         | Back                                        |
| ------------- | ------------------------------------------- |
| Fixture scope | Test (default) or worker                    |
| Auto fixture  | Runs for every test without being asked for |
| `mergeTests`  | Combines fixture sets into one `test`       |
| Flow          | Page objects combined into a journey        |
| Storage state | Saved cookies and storage: start signed in  |

## Summary

Fixtures prepare and clean up what tests need, with the right scope. Page objects, components and
flows keep the "how" out of tests and come in as fixtures. Sign in once, save the storage state, and
start other tests from it, one session per role.

## Revision

In a week, write from memory a fixture with clean-up and a set-up test that saves storage state.

## See also

- [Playwright 2: the runner](02-the-runner.md).
- Next: [Playwright 4: debugging and reports](04-debugging-and-reports.md).
- [Framework design](../../03-framework-design.md); [Test frameworks and testing concepts](../../level-0/10-frameworks-and-concepts.md).
