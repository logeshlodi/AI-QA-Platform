# Playwright 1: locators, actions and assertions

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [Your first test in 15 minutes](../../first-test-in-15-minutes.md);
  [JavaScript from zero](../../level-0/08-javascript-from-zero.md) for `async` and `await`
- **Learning objectives:** by the end you can
  - choose a [locator](../../glossary.md#locator) the way a user would find the element, and say why it beats [CSS](../../glossary.md#css) or XPath;
  - explain what [Playwright](../../glossary.md#playwright) waits for before it clicks or types;
  - write web-first [assertions](../../glossary.md#assertion), and use `expect.poll`, `toPass` and soft assertions when they fit.

This is the first chapter of the Playwright course. The course goes from these basics to running
suites at scale, debugging, and the architecture of a framework like this one.

## Concept: locators

### What it is

A locator describes how to find an element on the page, such as "the button named Login". It does
not find anything when you create it. It finds the element each time you act on it or check it.

### Why we need it

A test must find the same element on every run, even after the page re-renders or a developer
changes the styling. Locators that follow what a user sees survive those changes.

### Simple explanation

```ts
page.getByRole('button', { name: 'Login' }); // what a screen reader calls it: best
page.getByLabel('Email'); // a form field by its label
page.getByPlaceholder('Username'); // by the hint text inside the field
page.getByText('Products'); // by visible text
page.getByTestId('title'); // by a data-test attribute the developers added for tests
page.locator('.btn-primary'); // CSS: last resort, it changes with the styling
```

Use the first one in that list that identifies the element. Narrow a list with `filter`, or look
inside another locator:

```ts
const card = page.getByTestId('inventory-item').filter({ hasText: 'Sauce Labs Backpack' });
await card.getByRole('button', { name: 'Add to cart' }).click();
```

### Analogy

Directions to a shop. "The bakery on Main Street" still works when the shop is repainted. "The third
blue door after the lamp post" breaks when someone moves the lamp post. Role and label locators are
the first kind; CSS chains and XPath are the second.

### Diagram

```mermaid
flowchart TD
  Q{How does a user find it?} --> R[By its role and name: getByRole]
  Q --> L[By a label: getByLabel]
  Q --> P[By a hint: getByPlaceholder]
  Q --> T[By its text: getByText]
  Q --> N{Nothing user-facing?}
  N --> ID[A test id: getByTestId]
  N --> C[CSS, with a comment why]
```

### Real-world example

A team's tests used `div:nth-child(3) > button`. A redesign moved one panel and 140 tests failed,
though the app worked. The same tests rewritten with `getByRole` passed through the next redesign.

### Enterprise and production example

Large teams agree a locator order and enforce it with lint rules. They ask developers for accessible
names and `data-test` ids as part of the [definition of done](../../glossary.md#definition-of-done). Locators then live in [page objects](../../glossary.md#page-object), so a
change is made once.

### In this repository

- [`packages/playwright-framework/tests/locators`](../../../../packages/playwright-framework/tests/locators)
  has one spec per locator kind: role, label, placeholder, text, test id, filter, chaining, frames,
  shadow [DOM](../../glossary.md#dom) and more.
- [`login.page.ts`](../../../../packages/playwright-framework/src/pages/saucedemo/login.page.ts) shows
  the house style: locators as fields, each with `.describe('…')`, so reports name them in words.
- `AGENTS.md` sets the order: `getByRole` with a name, `getByLabel`, `getByPlaceholder`, `getByText`,
  `getByTestId`, and CSS only when nothing user-facing identifies the element.

### When to use it and when not to

- Use role locators for anything interactive: buttons, links, fields, checkboxes, headings.
- Use a test id when the element has no role or text a user would use, such as a price cell.
- Do not use XPath in a suite. Do not use `.first()` or `.nth()` to hide a locator that matches
  several elements: make it specific instead.

### Advantages and disadvantages

| Advantages                                             | Disadvantages                                                   |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| Survive restyling and re-renders                       | Need accessible markup; poor markup makes role locators awkward |
| Read like the user's intent                            | Text locators change when the copy or the language changes      |
| Strict: an ambiguous locator fails instead of guessing | Strictness surprises people at first                            |

### Common mistakes

1. Copying a CSS path from the browser's developer tools. It encodes the layout, which will change.
2. `.first()` to silence a strict-mode error. The test then acts on whichever element comes first.
3. A text locator for a long sentence that the copywriters will edit next week.

### Best practices

- Ask "what would a user say to find this?" and turn the answer into a locator.
- Run `npx playwright codegen` to see which locator Playwright suggests, then check it is the best one.
- Give each locator a `.describe()` so [traces](../../glossary.md#trace) and errors name it.

### Production recommendations

Turn on the Playwright lint rules that refuse raw selectors (this [repository](../../glossary.md#repository) uses
`playwright/no-raw-locators`). Review new locators like code, and track how many tests use CSS.

### Told three ways

- **To a junior engineer:** find elements the way a person would: by role and name first.
- **To a senior engineer:** locators are lazy and strict; keep them user-facing, in page objects,
  with an agreed order enforced by lint.
- **In an interview:** "I use getByRole with a name first, then label, placeholder, text and test id,
  and CSS only with a reason. Locators are strict, so an ambiguous one fails. In this repository the
  order is a rule in AGENTS.md and the locator specs show each kind."

### Questions

- **Interview:** What is a strict-mode violation?
  <details><summary>Answer</summary>Acting on a locator that matches more than one element. Playwright
  refuses rather than guess; make the locator specific.</details>
- **Coding:** Write a locator for the "Add to cart" button of the Bike Light card on SauceDemo.
  <details><summary>Answer</summary>`page.getByTestId('inventory-item').filter({ hasText: 'Sauce Labs Bike Light' }).getByRole('button', { name: 'Add to cart' })`</details>
- **Scenario:** A redesign broke 50 tests but no feature. What do you change first?
  <details><summary>Answer</summary>The locators: move them to user-facing ones, in page objects.</details>

## Concept: actions and auto-waiting

### What it is

An action is something a user does: `click`, `fill`, `press`, `check`, `selectOption`, `hover`,
`setInputFiles`, `dragTo`. Before each action, Playwright waits until the element is ready for it.
That waiting is called **auto-waiting**.

### Why we need it

Pages are never instant. Buttons appear after data loads; dialogs animate in; a spinner covers a
field. A tool that clicks at once clicks too early. Auto-waiting removes the guesswork, and with it
the fixed sleeps that make tests slow and [flaky](../../glossary.md#flaky-test).

### Simple explanation

Before `click()`, Playwright checks that the element is:

1. **attached** to the page,
2. **visible**,
3. **stable** (not moving or animating),
4. **enabled**,
5. able to **receive events** (nothing on top of it).

`fill()` also checks the field is editable. If all checks pass, it acts. If not, it retries until the
action timeout and then fails, saying which check did not pass.

### Analogy

A polite driver at a crossing. They do not drive on at a fixed count of five seconds. They wait until
the light is green and nobody is crossing, however long that takes, and then go at once.

### Diagram

```mermaid
sequenceDiagram
  participant Test
  participant PW as Playwright
  participant Page
  Test->>PW: click(Login button)
  loop until ready or the timeout
    PW->>Page: attached? visible? stable? enabled? receives events?
    Page-->>PW: not yet
  end
  PW->>Page: real mouse click at the element's centre
  PW-->>Test: done
```

### Real-world example

A checkout button is disabled until the address is valid. A test that clicks with a fixed 1-second
sleep fails on a slow day. With auto-waiting, the click happens the moment the button is enabled.

### Enterprise and production example

On a busy [CI](../../glossary.md#ci) [runner](../../glossary.md#runner), pages are slower than on a laptop. Suites that rely on auto-waiting and
web-first assertions keep the same pass rate there. Suites with sleeps become flaky first in CI,
which is where flakiness costs most.

### In this repository

[`tests/features/auto-wait.spec.ts`](../../../../packages/playwright-framework/tests/features/auto-wait.spec.ts)
uses pages that each break a naive assumption. One button appears after a delay. Another is covered
by a different element, so `click()` scrolls until the field receives the event. A third needs a real
mouse click, which Playwright sends. The lint rule `playwright/no-wait-for-timeout` is an error here,
so a fixed sleep cannot get into a spec.

### When to use it and when not to

- Rely on it for every action: write the action, not a wait before it.
- Do not use `force: true` to skip the checks unless you know why; the repository rules require a
  comment saying why.
- Do not use `waitForTimeout`. Wait for a named condition instead (next concept).

### Advantages and disadvantages

| Advantages                                   | Disadvantages                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| No sleeps: tests are as fast as the page     | A real [bug](../../glossary.md#bug) (a covered button) shows up as a timeout to read |
| Real input events, as a user would send them | The action timeout must suit slow pages in CI                                        |

### Common mistakes

1. `await page.waitForTimeout(2000)` before a click. It is too long on a fast day and too short on a
   slow one.
2. `force: true` to get past "element is not visible". The user cannot click it either; that is a bug.
3. Forgetting `await` before the action (lab 04).

### Best practices

- Read the error: Playwright names the check that failed ("element is outside of the viewport").
- Use `pressSequentially` only when the page reacts to each key; `fill` is faster otherwise.

### Production recommendations

Set the action and navigation timeouts once in the config, not per call. Keep the lint rules against
fixed waits and `force` as errors, so they cannot creep in.

### Told three ways

- **To a junior engineer:** just write the action; Playwright waits until the element is ready.
- **To a senior engineer:** actionability checks replace sleeps; failures name the failed check, and
  `force` is a code smell that hides real bugs.
- **In an interview:** "Before an action Playwright checks the element is attached, visible, stable,
  enabled and receives events, and retries until the timeout. I never add sleeps. The auto-wait spec
  here shows a delayed button and a covered field."

### Questions

- **Interview:** Name the actionability checks for a click.
  <details><summary>Answer</summary>Attached, visible, stable, enabled, receives events.</details>
- **Coding:** Replace `await page.waitForTimeout(3000); await page.click('#save');` with good code.
  <details><summary>Answer</summary>`await page.getByRole('button', { name: 'Save' }).click();`</details>
- **Scenario:** A click fails with "another element would receive the click". What is happening?
  <details><summary>Answer</summary>Something covers the element (a banner, a spinner). Fix the
  page or close the overlay; do not force the click.</details>

## Concept: web-first assertions

### What it is

A web-first assertion checks the page and keeps checking until it passes or times out, such as
`await expect(locator).toHaveText('Products')`. Others in the family include `toBeVisible`,
`toHaveCount`, `toHaveURL`, `toHaveValue` and `toHaveAttribute`.

### Why we need it

The page changes after an action, but not instantly. Reading the text once and comparing it checks
too early. A web-first assertion waits for the expected state, so the test neither sleeps nor flakes.

### Simple explanation

```ts
// Good: retries until the text is "Products" (default timeout 5 seconds).
await expect(page.getByTestId('title')).toHaveText('Products');

// Bad: reads once, now, and compares; fails if the page is a moment late.
expect(await page.getByTestId('title').textContent()).toBe('Products');
```

For a value that is not on a locator, `expect.poll` retries a function:

```ts
await expect.poll(() => readOrderStatus(orderId)).toBe('confirmed');
```

`expect(…).toPass()` retries a whole block. `expect.soft(…)` records a failure but lets the test
carry on, which is useful for checking several fields of one page.

### Analogy

Waiting for a kettle. You do not look once and declare "not boiling, broken". You watch until it
boils, and only call it broken if it has not boiled after a sensible time.

### Diagram

```mermaid
flowchart LR
  A[Action: click Login] --> E{"expect(title).toHaveText('Products')"}
  E -- not yet --> W[wait a moment] --> E
  E -- matches --> P[Pass]
  E -- timeout --> F["Fail: shows expected, received, and the call log"]
```

### Real-world example

After "Place order", a page shows "Processing…" and then "Order confirmed". A one-time read sees
"Processing…" and fails. `toHaveText('Order confirmed')` waits through it.

### Enterprise and production example

Teams make the assertion the only kind of wait in [UI](../../glossary.md#ui) tests: no sleeps, no `isVisible()` checks in
`if` statements. Failures then always come with the expected value, the received value and a trace,
which makes triage in CI fast.

### In this repository

- [`tests/features/assertions.spec.ts`](../../../../packages/playwright-framework/tests/features/assertions.spec.ts)
  shows a web-first assertion that waits for slow [AJAX](../../glossary.md#ajax), `expect.poll` on a progress bar, and a custom
  matcher with its own failure message.
- The lint rule `playwright/prefer-web-first-assertions` is an error, and `AGENTS.md` forbids
  `if (await x.isVisible())` branches.
- [Lab 01](../../../../packages/examples/labs/01-hard-wait) replaces a sleep with an assertion;
  [lab 04](../../../../packages/examples/labs/04-missing-await) finds an assertion that was never
  awaited.

### When to use it and when not to

- Use a web-first assertion for anything on the page.
- Use `expect.poll` for values from an [API](../../glossary.md#api), a database or a file that change over time.
- Do not use `toPass` for a single locator check; a web-first assertion already retries.

### Advantages and disadvantages

| Advantages                                                    | Disadvantages                                            |
| ------------------------------------------------------------- | -------------------------------------------------------- |
| Waits exactly as long as needed, then fails with a clear diff | A wrong expectation only fails after the timeout         |
| Replaces every kind of manual wait                            | Easy to forget the `await`, which makes it check nothing |

### Common mistakes

1. `expect(await locator.isVisible()).toBe(true)`: reads once. Use `await expect(locator).toBeVisible()`.
2. Raising the timeout to fix a flaky assertion, when the real cause is a wrong locator.
3. Assertions inside `if`, so a test sometimes checks nothing.

### Best practices

- Assert what a user would see, not internal state.
- Prefer `toHaveText` and `toHaveCount` over reading values into variables.
- Name a slow step's timeout where it is slow, and mark a slow test with `test.slow()`.

### Production recommendations

Keep the default `expect` timeout short in the config, and raise it only for known slow steps, with a
comment. Fail the lint on non-web-first assertions, as this repository does.

### Told three ways

- **To a junior engineer:** `await expect(locator).toHaveText(…)` waits for the text; never read and compare.
- **To a senior engineer:** web-first assertions are the only waits a UI test needs; poll for
  non-DOM state; keep timeouts in config.
- **In an interview:** "I use web-first assertions, which retry until the page matches or time out, and
  expect.poll for values outside the page. There are no sleeps or isVisible branches. Here a lint rule
  enforces it and lab 01 teaches it."

### Questions

- **Interview:** Why is `expect(await el.textContent()).toBe('x')` flaky?
  <details><summary>Answer</summary>It reads once, immediately; if the page updates a moment later
  the test fails. A web-first assertion retries.</details>
- **Coding:** Wait until an order's status, read from an API helper, is "confirmed".
  <details><summary>Answer</summary>`await expect.poll(() => api.orderStatus(id)).toBe('confirmed');`</details>
- **Scenario:** A test fails with "Expected: Products, Received: (empty)" in CI only. First step?
  <details><summary>Answer</summary>Open the trace: see what the page showed, then check the
  locator and what the step before it did.</details>

## Exercises

1. Rewrite three locators from a test you have seen elsewhere so they follow the locator order.
2. List the actionability checks for `fill()` and for `check()`.
3. Turn `if (await banner.isVisible()) { … }` into a test that does not branch.

## Hands-on lab

Do [lab 01](../../../../packages/examples/labs/01-hard-wait), [lab 03](../../../../packages/examples/labs/03-strict-mode)
and [lab 04](../../../../packages/examples/labs/04-missing-await) in order, without opening the
solutions: `pnpm lab 01`, `pnpm lab 03`, `pnpm lab 04`.

## Mini project

On SauceDemo, write a spec that adds two products, opens the cart and checks both names and the item
count. Use only user-facing locators and web-first assertions. Run it ten times with
`--repeat-each=10`: it must pass every time.

## Quiz

1. Which locator comes first in the order? <details><summary>Answer</summary>`getByRole` with a name.</details>
2. What does Playwright wait for before a click? <details><summary>Answer</summary>Attached, visible, stable, enabled, receives events.</details>
3. What do you use to wait for a value from an API? <details><summary>Answer</summary>`expect.poll`.</details>

## Flashcards

| Front                 | Back                                                 |
| --------------------- | ---------------------------------------------------- |
| Locator               | A lazy, strict description of how to find an element |
| Strict-mode violation | The locator matched more than one element            |
| Auto-waiting          | Actionability checks before each action              |
| Web-first assertion   | `await expect(locator)…`: retries until it matches   |
| `expect.poll`         | Retries a function's value until the matcher passes  |

## Summary

Find elements the way a user does, with strict, user-facing locators. Write the action and let
Playwright wait until the element is ready. Check results with web-first assertions, which retry.
No sleeps, no `force`, no `isVisible` branches.

## Revision

In a week, write from memory a test that signs in and checks the title, using only role, placeholder
and test-id locators.

## See also

- Next in the course: Playwright 2, the runner (config, projects, timeouts, retries).
- [Locators](../../01-locators.md) and [Playwright features](../../02-playwright-features.md), the
  shorter guides on the learning path.
