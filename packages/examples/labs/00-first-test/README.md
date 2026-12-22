# Lab 00: your first test

**Guide:** [Your first test in 15 minutes](../../../../docs/learning/first-test-in-15-minutes.md).

## Symptom

`exercise.spec.ts` opens SauceDemo's login page and then expects a page title of `TODO`. It fails
after five seconds: there is no title yet, because nobody has signed in.

## Your task

Finish the test, as the guide shows, so that it signs in as `standard_user` and checks that the page
says `Products`.

```bash
pnpm lab 00
```

## Hints

1. The login form has a Username field, a Password field and a Login button. Which locators find
   them the way a user would?
2. Every action and every check needs `await`.
3. The password is printed on SauceDemo's login page.

## What you should come away with

A test is set up, act, check. Locators find what the user sees; `await expect(...)` waits for it and
fails with a clear message when it is not there.
