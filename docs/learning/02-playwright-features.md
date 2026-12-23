# Playwright features

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Playwright 2: the runner](courses/playwright/02-the-runner.md) and
  [Locators](01-locators.md)
- **Learning objectives:** by the end you can
  - find the spec that shows a given [Playwright](glossary.md#playwright) feature;
  - start a test from a chosen browser state: signed in, offline, in another country, at a fixed
    time;
  - say what each fixed state costs a test in realism.

This guide maps the features that keep a big suite fast and honest: waiting, the network, the
browser's state and the [runner](glossary.md#runner). There is one spec per feature in
`packages/playwright-framework/tests/features/`. The Playwright course teaches each idea step by
step.

## Waiting and assertions

| Spec                 | The point                                                                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto-wait.spec.ts`  | Actions wait until the element is visible, stable, enabled and not covered. The click is a real mouse click, not a synthetic one. A covered field is scrolled into view                                                |
| `assertions.spec.ts` | Web-first [assertions](glossary.md#assertion) retry until they pass or time out; `expect.poll` retries a value; `toPass` retries a block; soft assertions collect every failure; a custom matcher with `expect.extend` |

The rule: **never sleep.** `waitForTimeout(2000)` is either too short ([flaky](glossary.md#flaky-test)) or too long (slow), usually
both on different machines. Wait for the thing you care about instead: `await expect(locator).toHaveText(...)`.
ESLint enforces it here (`playwright/no-wait-for-timeout` is an error).

## Network

| Spec                      | The point                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `network-mocking.spec.ts` | `page.route`: observe a real response, fulfil with made-up data, modify the real response on its way, abort to see how the page copes                                    |
| `har.spec.ts`             | Record a [HAR](glossary.md#har), edit it, replay it with `routeFromHAR`                                                                                                  |
| `websocket.spec.ts`       | `routeWebSocket` answers the messages a page sends                                                                                                                       |
| `service-workers.spec.ts` | A worker visible on the context, offline from the worker's cache, `context.route` seeing the worker's own requests, and blocking workers so `page.route` sees everything |

Register a route **before** the request happens, usually before `goto`. A route added after the page
has loaded only affects later requests (lab 06).

## State, identity and the browser

| Spec                         | The point                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------ |
| `auth-storage-state.spec.ts` | Start already logged in from a saved `storageState`; inject a session cookie         |
| `basic-auth.spec.ts`         | [HTTP](glossary.md#http) basic auth through `httpCredentials`                        |
| `browser-state.spec.ts`      | Cookies and local storage, and what survives a reload                                |
| `emulation.spec.ts`          | Geolocation and permissions, locale and timezone, dark mode, offline, a frozen clock |
| `dialogs-and-tabs.spec.ts`   | Alerts, confirms and prompts; right-click; a link that opens a new tab               |
| `files-and-drag.spec.ts`     | Upload a file made in memory, download and save one, drag and drop                   |
| `mouse-and-keyboard.spec.ts` | Hover, key presses, selecting from a dropdown                                        |

The `auth` setup project (`tests/setup/auth.setup.ts`) logs in once and saves the session; the browser
projects depend on it and start from that state. Logging in through the [UI](glossary.md#ui) in every test is the
commonest reason a suite is slow.

## The runner

| Spec                        | The point                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `execution.spec.ts`         | `test.step`, conditional skip, serial mode, a worker [fixture](glossary.md#fixture) and an option override                           |
| `locks-and-shuffle.spec.ts` | Tests that share a lock name never run at the same time; `pnpm test:shuffle` runs in a random order and prints the seed to replay it |

Projects in `playwright.config.ts` run the same specs in Chromium, Firefox, WebKit, two phones, and real
Chrome and Edge. `setup` (target health check) and `auth` run first. [CI](glossary.md#ci) shards the UI specs three ways
and merges the reports.

## Quality checks that ride along

- `quality-checks.spec.ts`: console errors, broken images, link status, security headers and the tags that search engines read.
- `accessibility.spec.ts`: axe-core, [WCAG](glossary.md#wcag) 2.1 A and AA.
- `responsive-and-performance.spec.ts`: viewports and navigation timing.
- `visual/login.visual.spec.ts`: `toHaveScreenshot` against a baseline for each platform.

## Common mistakes

| Mistake                                                       | What happens                                        | Lab |
| ------------------------------------------------------------- | --------------------------------------------------- | --- |
| A sleep, then a plain read like `await locator.textContent()` | Fails on a slow day; reads before the page is ready | 01  |
| `expect(...)` without `await`                                 | The assertion never runs before the test ends       | 04  |
| A route registered after `goto`                               | The real response wins; the mock never applies      | 06  |
| One test relying on what another left behind                  | Passes in file order, fails alone or shuffled       | 05  |

## Concept: browser state and emulation

### What it is

Browser state is everything a browser remembers or claims about its user: cookies, storage,
location, language, time zone, colour scheme and clock. Emulation sets those values for one test.

### Why we need it

Many [bugs](glossary.md#bug) appear only in one state: at midnight, offline, in German, or with an expired session.
Waiting for the real state is slow or impossible. Setting it makes the test quick and the same
every time.

### Simple explanation

Every test gets a fresh browser context, like a new private window. You choose what that window
starts with:

```ts
test.use({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark' });

test('the page works offline', async ({ page, context }) => {
  await page.goto('/');
  await context.setOffline(true);
  // Now check what the user sees without a network.
});
```

### Analogy

A film set. The crew does not wait for rain; it turns on a hose. The scene is the same on every
take. The comparison stops at realism: a hose is not a storm, and an emulated phone is not a
phone.

### Diagram

```mermaid
flowchart TD
  T[Test starts] --> C[New browser context]
  S[Saved sign-in] --> C
  L[Locale, time zone, location] --> C
  K[Fixed clock] --> C
  C --> P[Page sees exactly this state]
```

### Real-world example

Think of a booking site that shows prices "until midnight". A team that tests only during office
hours never sees the change of day. A fixed clock at 23:59 shows it in a second.

### Enterprise and production example

Companies that sell in many countries run the same checkout specs in several locales. Each project
in the config sets its own language and time zone, so one spec covers ten markets.

### In this repository

- [`emulation.spec.ts`](../../packages/playwright-framework/tests/features/emulation.spec.ts) sets location, locale, dark mode,
  offline and a frozen clock.
- [`auth-storage-state.spec.ts`](../../packages/playwright-framework/tests/features/auth-storage-state.spec.ts) starts already signed in.
- [`browser-state.spec.ts`](../../packages/playwright-framework/tests/features/browser-state.spec.ts) shows what survives a reload.

### When to use it and when not to

- Use it when a result depends on time, place, language or sign-in.
- Use it when reaching the state by hand would take most of the test.
- Do not use it as proof that a real device works; that needs the real device.

### Advantages and disadvantages

| Advantages                       | Disadvantages                                          |
| -------------------------------- | ------------------------------------------------------ |
| The same result on every machine | An emulated phone keeps the desktop browser engine     |
| Rare states become easy to reach | A saved sign-in can expire and fail many tests at once |

### Common mistakes

1. Setting the clock after the page has loaded. The page has already read the real time.
2. Sharing one saved session between tests that change the account. One test signs the other out.
3. Calling a desktop browser with a small window "mobile testing". It checks the layout only.

### Best practices

- Set state in `test.use` or a fixture, so the test body holds only the behaviour.
- Freeze the clock whenever a page shows a date you assert.
- Check sign-in itself in its own spec, through the real page.

### Production recommendations

Record the time zone and locale in the config, never on the machine. A build server in another
country must give the same result as your laptop.

### Told three ways

- **To a junior engineer:** you can tell the browser where it is, what time it is and who is
  signed in, before the test starts.
- **To a senior engineer:** contexts are cheap and isolated; set state declaratively per project
  or file, and keep one path that earns the state for real.
- **In an interview:** "I set browser state instead of waiting for it: saved sign-in, locale, time
  zone, offline and a fixed clock. Each test gets its own context, so nothing leaks. I still keep
  one spec that signs in through the real page, because emulation skips that path."

### Questions

- **Interview:** What is a browser context?
  <details><summary>Answer</summary>An isolated session inside one browser, with its own cookies and storage. Playwright makes a new one for each test.</details>
- **Coding:** Run one spec file in French with a Paris time zone.
  <details><summary>Answer</summary>`test.use({ locale: 'fr-FR', timezoneId: 'Europe/Paris' });` at the top of the file.</details>
- **Scenario:** A date test passes on your laptop and fails in CI. What do you check first?
  <details><summary>Answer</summary>The time zone. The build machine usually uses universal time (UTC); set `timezoneId` in the config.</details>

## Exercises

1. For each of these, name the spec that shows it: a download, a dialog, a WebSocket message, a
   random test order.
2. Explain why a route must be registered before `goto`.
3. List three states of an app you know that are hard to reach by hand.

## Hands-on lab

Run the assertion specs, run the whole suite in a random order, and open a [trace](glossary.md#trace) from the report.
A correct result: the seed is printed, and the trace shows each wait.

```bash
npx pnpm test:ui tests/features/assertions.spec.ts
npx pnpm test:shuffle                  # random order; replay a failure with the printed seed
npx pnpm report:html                   # open a trace from the report: every wait is visible in it
```

## Mini project

Take one page of SauceDemo and test it in two locales, in dark mode, and offline. Put the settings
in the file, not in the test bodies. Note which of the four states the page handles badly.

## Quiz

`pnpm aiqa quiz --topic network` asks more questions on this subject. Three to start with:

1. When does a route registered after `goto` apply? <details><summary>Answer</summary>Only to later requests.</details>
2. What does `storageState` save? <details><summary>Answer</summary>Cookies and local storage, so a test can start signed in.</details>
3. What does `pnpm test:shuffle` prove? <details><summary>Answer</summary>That no test depends on the order of the others.</details>

## Flashcards

| Front           | Back                                                |
| --------------- | --------------------------------------------------- |
| Browser context | A fresh, isolated session for each test             |
| `storageState`  | Saved cookies and storage                           |
| `expect.poll`   | Retries a value until it matches                    |
| HAR             | A recording of network traffic that can be replayed |

## Summary

Never sleep: wait for what you care about. Control the network before the page loads. Set the
state of the browser instead of waiting for it, and keep one test that takes the real path.

## Revision

In a week, name five browser states you can set and one risk of each. Re-read
[`emulation.spec.ts`](../../packages/playwright-framework/tests/features/emulation.spec.ts) if you cannot.

## See also

- [Playwright 5: the network](courses/playwright/05-the-network.md) and
  [Playwright 3: fixtures, page objects and sign-in](courses/playwright/03-fixtures-page-objects-auth.md).
- Next: [Framework design](03-framework-design.md).
