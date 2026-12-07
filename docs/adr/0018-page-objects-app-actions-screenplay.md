# 0018. Page objects for screens, app actions for setup; no screenplay

Date: 2026-12-07. Status: accepted.

## Context

Three patterns are common for UI tests, and teams argue about them. To decide on evidence, the same
task (two products in the cart, and the cart says 2) is written all three ways in
`packages/playwright-framework/tests/patterns/cart.patterns.spec.ts`, against SauceDemo.

|            | Page objects                                           | App actions                                                                | Screenplay                                                |
| ---------- | ------------------------------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------- |
| The idea   | a class per screen; methods are what a user does there | set the state directly (cookies, storage, API); the screen is only checked | an actor with abilities performs tasks and asks questions |
| Here       | `src/pages`, `src/flows`                               | `src/app-actions.ts`                                                       | `src/screenplay` (example only)                           |
| Reads like | the screens                                            | the setup                                                                  | the business                                              |
| Speed      | as fast as the UI                                      | fastest: no clicks for setup                                               | as fast as the UI                                         |
| Coupled to | the screens' locators                                  | the app's internals (storage keys, cookies)                                | the screens, through tasks                                |
| Cost       | one class per screen                                   | breaks when the app's storage changes                                      | a vocabulary of actors, abilities, tasks, questions       |

## Decision

- **Page objects** (with flows on top) for everything a test does through the screens. They put each
  locator in one place, read close to the screen, and every engineer already knows them.
- **App actions** for setup a test is not about: a test of the cart starts with a full cart, not by
  clicking products in. The role fixture (`docs/fixtures.md`) is the same idea for signing in; the
  data suites seed through the API.
- **No screenplay.** It earns its keep where many actors share long business tasks across several
  interfaces. Here the flows already give the business-level steps, and the extra vocabulary would be
  one more thing to learn for no test that needs it. The example stays, as the comparison.

## Consequences

- A spec that clicks through screens it is not testing is a review finding: use an app action.
- An app action is tied to the app's internals; each one names what it relies on (SauceDemo: the
  `session-username` cookie and the `cart-contents` storage key), so a break is found at once.
