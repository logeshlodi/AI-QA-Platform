# Locators

Chapter-template: v1

## About this chapter

- **Read time:** 30 minutes
- **Difficulty:** Beginner to intermediate
- **Prerequisites:** [Playwright 1: locators, actions and assertions](courses/playwright/01-locators-actions-assertions.md)
- **Learning objectives:** by the end you can
  - say which spec shows each kind of [locator](glossary.md#locator);
  - narrow a locator to one element without counting positions;
  - explain what a [strict mode](glossary.md#strict-mode) error is telling you.

This guide is the map of the locator specs. Every locator type has its own spec in
`packages/playwright-framework/tests/locators/`, each against a real page. The course chapter
teaches locators from the start; this one adds how to scope, filter and combine them.

## The order to reach for them

1. **`getByRole`** with a name: how a user and a screen reader see the page. Survives class, id and
   layout changes. `role.spec.ts`
2. **`getByLabel`, `getByPlaceholder`, `getByAltText`, `getByTitle`**: the other ways people identify
   things. `label.spec.ts`, `placeholder.spec.ts`, `alt-text.spec.ts`, `title.spec.ts`
3. **`getByText`** for content that is not interactive. `text.spec.ts`
4. **`getByTestId`** when the team adds test ids. The attribute is configurable: this [repo](glossary.md#repository) uses
   `data-test` for SauceDemo (`playwright.config.ts`) and overrides it to `data-testid` for TodoMVC.
   `test-id.spec.ts`
5. **[CSS](glossary.md#css), then XPath**, last, with the reason written down. `css.spec.ts`, `xpath.spec.ts`

## Specs and what each one teaches

| Spec                         | The point                                                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `role.spec.ts`               | Role plus accessible name; heading `level`; checkbox `checked` state                                                             |
| `text.spec.ts`               | Whitespace is normalised, `exact` and regex narrow a substring match, a non-breaking space counts as a space                     |
| `dynamic-attributes.spec.ts` | An id regenerated on every load breaks an id locator; role and name survive. Match one class token, never the whole class string |
| `filter.spec.ts`             | `filter({ hasText, hasNotText, has, hasNot })` narrows a list by content or by what an item contains                             |
| `chaining-within.spec.ts`    | Chaining searches inside the previous match; `within()` picks one column across every row                                        |
| `and-or.spec.ts`             | `or()` waits for whichever of two outcomes appears; `and()` needs one element to match both                                      |
| `nth.spec.ts`                | `first`, `last`, `nth`, `count`, `all` on a table                                                                                |
| `visible.spec.ts`            | Eight ways to hide a button, and which ones [Playwright](glossary.md#playwright) counts as hidden                                |
| `frames.spec.ts`             | `frameLocator` into nested frames; `contentFrame`; a selector-less frame locator                                                 |
| `shadow-dom.spec.ts`         | CSS and `getBy*` pierce open shadow roots; XPath does not                                                                        |
| `locator-handler.spec.ts`    | `addLocatorHandler` closes a modal that appears at random and blocks a click                                                     |
| `aria-snapshot.spec.ts`      | `toMatchAriaSnapshot` asserts the structure of a whole list at once                                                              |
| `describe.spec.ts`           | `describe()` gives a locator a readable name in [traces](glossary.md#trace) and errors                                           |
| `custom-engine.spec.ts`      | `selectors.register` adds your own selector engine                                                                               |
| `legacy-layout.spec.ts`      | `:right-of`, `:below`, `:near` still work; the modern equivalent needs no coordinates                                            |

## Ideas worth being able to explain

- **A locator is a recipe, not an element.** It is resolved again on every action, which is why it
  survives re-renders and why there is no "stale element" in Playwright.
- **Strict mode.** An action on a locator that matches more than one element fails instead of picking
  one. That failure is a gift: it tells you the locator is ambiguous before it clicks the wrong thing.
- **Auto-waiting belongs to actions and web-first [assertions](glossary.md#assertion)**, not to `locator()` itself. Creating a
  locator does nothing; `click()` and `expect(...).toBeVisible()` wait.
- **Accessibility and testability are the same work.** A button with no accessible name is hard to
  test and hard to use. When `getByRole` cannot find something, the page often has a [bug](glossary.md#bug).

## Common mistakes

| Mistake                                                          | Why it hurts                                                         | Lab |
| ---------------------------------------------------------------- | -------------------------------------------------------------------- | --- |
| Copying an id or a long CSS path from DevTools                   | Breaks on the next build or the next page load                       | 02  |
| A locator that matches several elements, "fixed" with `.first()` | Hides the ambiguity; clicks whichever renders first                  | 03  |
| `nth(2)` to pick a row                                           | Breaks when the order or the data changes; filter by content instead | 03  |
| XPath on `text()`                                                | Defeated by extra whitespace and nested tags (`text.spec.ts`)        | —   |

## Concept: narrowing a locator to one element

### What it is

Narrowing means starting from a locator that matches several elements and adding a condition until
exactly one is left. The tools are `filter`, chaining, `and`, `or` and the exact name.

### Why we need it

Real pages repeat themselves: twelve product cards, each with an "Add to cart" button. Playwright
refuses to act when a locator matches more than one element. That refusal is called strict mode,
and narrowing is the honest answer to it.

### Simple explanation

Say what makes your element different, in words the user would use:

```ts
const card = page.getByTestId('inventory-item').filter({ hasText: 'Sauce Labs Backpack' });
await card.getByRole('button', { name: 'Add to cart' }).click();
```

The first line picks the card by its content. The second looks only inside that card.

### Analogy

Finding a person in an office. "The third desk" fails when somebody moves. "The desk with the
Backpack sign, then its drawer" still works. The comparison stops where two desks carry the same
sign: then you need one more fact.

### Diagram

```mermaid
flowchart LR
  A[All cards: 6] -->|filter by product name| B[One card]
  B -->|button inside it| C[One button]
  A -->|"nth(2)"| D[Whichever card is third today]
```

### Real-world example

Picture a shop that sorts its products by popularity. A test that clicks the third card buys a
different product each week, and one day it buys one that is sold out.

### Enterprise and production example

In a large suite the narrowing lives in one place, a component object for the card or the table
row. Forty specs then call `card(name)`, and a change to the card is one edit.

### In this repository

- [`filter.spec.ts`](../../packages/playwright-framework/tests/locators/filter.spec.ts) narrows a list by content and by what
  an item contains.
- [`chaining-within.spec.ts`](../../packages/playwright-framework/tests/locators/chaining-within.spec.ts) searches inside an earlier match.
- [`and-or.spec.ts`](../../packages/playwright-framework/tests/locators/and-or.spec.ts) combines two locators.
- [`inventory.page.ts`](../../packages/playwright-framework/src/pages/saucedemo/inventory.page.ts) has `card(name)`, the pattern the specs
  reuse.

### When to use it and when not to

- Use it when a page repeats the same control: cards, rows, dialogs.
- Use it when a strict mode error lists several matches.
- Do not use it when a role and a name already match one element; extra conditions only add ways
  to break.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                                   |
| ------------------------------------------------- | ----------------------------------------------- |
| Survives a new order and new items                | Needs content that is unique in the list        |
| The error names every match when it is not unique | A long chain is harder to read than one locator |

### Common mistakes

1. Adding `.first()` to silence strict mode. The test then clicks whatever happens to render first.
2. Filtering by text that is also part of another item, such as "Bike" beside "Bike Light". Use an
   exact match.
3. Using `nth(2)` for "the Backpack row". The number describes today, not the row.

### Best practices

- Filter by what the user reads, then act inside the result.
- Put a repeated filter in a [page object](glossary.md#page-object) method with a clear name.
- Read the matches a strict mode error prints; the right filter is often in that list.

### Production recommendations

Keep the lint rules that refuse raw selectors switched on. Review every new `first`, `last` and `nth`:
each one needs a reason, such as "the newest message is always last".

### Told three ways

- **To a junior engineer:** pick the card by its name, then the button inside the card.
- **To a senior engineer:** strictness makes ambiguity a failure instead of a wrong click; filter
  by content and keep the filter in a component object.
- **In an interview:** "When a locator matches several elements I narrow it by content, not by
  position. For example I filter the product cards by name and look for the button inside that
  card. In this repository that is the card method of the inventory page object."

### Questions

- **Interview:** What does a strict mode error tell you?
  <details><summary>Answer</summary>The locator matched more than one element, and Playwright will not guess. The message lists the matches, which usually shows the missing condition.</details>
- **Coding:** Write a locator for the "Remove" button of the "Sauce Labs Onesie" card.
  <details><summary>Answer</summary>`page.getByTestId('inventory-item').filter({ hasText: 'Sauce Labs Onesie' }).getByRole('button', { name: 'Remove' })`</details>
- **Scenario:** A test buys the wrong product after the shop changed its sort order. What do you look for?
  <details><summary>Answer</summary>A position: `nth`, `first`, `last` or a CSS child selector. Replace it with a filter on the product name.</details>

## Exercises

1. Open three locator specs and say, in one sentence each, what they prove.
2. Rewrite `page.locator('.row').nth(4)` for a table row that holds the order number 1042.
3. Find a page where `getByRole` cannot find a button you can see. Write down what is missing from
   its markup.

## Hands-on lab

Run the locator specs, then let Playwright suggest locators for a page you know. A correct result:
every spec passes, and you can say why each suggestion is or is not the best choice.

```bash
npx pnpm test:ui tests/locators                   # all locator specs, Chromium
npx pnpm --filter @aiqa/playwright-framework exec playwright codegen https://www.saucedemo.com
```

Codegen suggests a locator for anything you click. Compare its choice with the order above.

The second command opens a browser and suggests a locator for anything you click. Compare its
choice with the order at the top of this guide.

## Mini project

Choose a public page with a table. Write a page object with one method, `row(name)`, that returns
the row by its content. Write two tests that use it, then sort the table and check that both still
pass.

## Quiz

`pnpm aiqa quiz --topic locators` asks more questions on this subject. Three to start with:

1. What should you do about a strict mode error? <details><summary>Answer</summary>Add a condition that makes the locator match one element.</details>
2. Why is `nth(2)` fragile? <details><summary>Answer</summary>It depends on the order and on the data.</details>
3. Which locators reach inside an open shadow root? <details><summary>Answer</summary>CSS and the `getBy` family. XPath does not.</details>

## Flashcards

| Front                 | Back                                                   |
| --------------------- | ------------------------------------------------------ |
| Strict mode           | An action on several matches fails instead of guessing |
| `filter({ hasText })` | Keeps only the items that contain the text             |
| Chaining              | Searches inside the previous match                     |
| `or()`                | Matches whichever of two elements appears              |

## Summary

Start from what the user sees. When several elements match, narrow by content and look inside the
result. Treat a strict mode error as advice, and keep repeated filters in page objects.

## Revision

In a week, open [`filter.spec.ts`](../../packages/playwright-framework/tests/locators/filter.spec.ts) again. Then answer from
memory: how do you click a button inside one card of twelve?

## See also

- [Playwright 1: locators, actions and assertions](courses/playwright/01-locators-actions-assertions.md), the full lesson on locators.
- Next: [Playwright features](02-playwright-features.md).
- Labs [02](../../packages/examples/labs/02-brittle-locator) and
  [03](../../packages/examples/labs/03-strict-mode), on brittle and ambiguous locators.
