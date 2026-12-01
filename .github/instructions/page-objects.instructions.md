---
applyTo: "**/src/{pages,components,flows,screens}/**/*.ts"
description: Rules for page objects, components, flows and mobile screen objects
---
<!-- Generated from ai-kit/instructions/page-objects.instructions.md by pnpm ai-kit:sync. Edit the source, not this file. -->

# Page objects, components, flows and screen objects

## Mandatory

- A page object extends `BasePage` (web) or the screen base (mobile) and lives in `src/pages/<site>/`
  or `src/screens/`; register it as a fixture.
- Expose locators as readonly properties with `.describe('<what the user sees>')`, and user actions
  as methods named for the user's intent (`addToCart(item)`, not `clickButton3()`).
- Locator order: `getByRole` with a name, `getByLabel`, `getByPlaceholder`, `getByText`, `getByTestId`;
  CSS only when nothing user-facing identifies the element.
- Mobile: accessibility ID (`~id`), then resource ID, then UiSelector; XPath only with a comment why.
- Flows compose page objects into a journey; components hold a repeated part of a page.

## Forbidden

- Assertions about business outcomes (keep those in specs); "the page has loaded" is the exception.
- Fixed waits; returning raw `ElementHandle`s; swallowing errors with empty `catch`.
- Test data or credentials inside a page object.

## Error-message template

`<class>.<member> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`
