# TypeScript for QA 3: async code and errors

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Functions, objects and classes](02-functions-objects-classes.md)
- **Learning objectives:** by the end you can
  - explain what a [promise](../../glossary.md#promise) is and why every [Playwright](../../glossary.md#playwright) call is awaited;
  - run independent work at the same time with `Promise.all`, and know when not to;
  - throw and catch errors that say what went wrong, with error classes and a cause.

## Concept: promises and async/await

### What it is

A **promise** is a value that is not ready yet: the result of a click, a page load or an [HTTP](../../glossary.md#http) request.
It later settles as either fulfilled (with a value) or rejected (with an error). `async` marks a function
that returns a promise; `await` pauses that function until a promise settles, then gives its value or
throws its error.

### Why we need it

A browser and a server work at their own speed. Nearly every Playwright call talks to the browser, so it
returns a promise. Forgetting `await` means the test moves on before the action has happened.

### Simple explanation

```ts
// Without await, the next line runs before the click has finished.
async function addToCart(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: `Add ${name}` }).click();
}

// A forgotten await: the test can end before the assertion runs, and pass by mistake.
test('cart shows one item', async ({ page }) => {
  await addToCart(page, 'Backpack');
  expect(page.getByTestId('cart-count')).toHaveText('1'); // missing await
});

// The type tells you a value is not ready: Promise<string> is not a string.
const title: Promise<string> = page.title();
const ready: string = await page.title();
```

### Analogy

A promise is a restaurant buzzer. You get it straight away, but the food comes later. `await` is
standing at the counter until it buzzes; forgetting it is leaving with the buzzer and no food.

### Diagram

```mermaid
sequenceDiagram
  participant T as Test
  participant B as Browser
  T->>B: click() returns a promise
  Note over T: await pauses the test here
  B-->>T: promise fulfilled (clicked)
  T->>B: expect(...).toHaveText() returns a promise
  B-->>T: fulfilled, or rejected after the timeout
```

### Real-world example

A suite passed for months while a checkout [bug](../../glossary.md#bug) was live. One [assertion](../../glossary.md#assertion) had no `await`, so the test ended
before the assertion could fail. A lint rule found eleven more like it.

### Enterprise and production example

Teams make a missing `await` a lint error, so it never reaches review. Web-first assertions
(`await expect(locator)…`) retry until they pass or time out, which replaces fixed waits.

### In this repository

- `eslint-plugin-playwright`'s recommended rules, turned on in `eslint.config.mjs`, include
  `missing-playwright-await`: an un-awaited `expect(locator)` or Playwright action fails `pnpm lint`.
- Fixed waits (`waitForTimeout`, `sleep`, `setTimeout`) are forbidden in tests by AGENTS.md; specs
  await named conditions and use `expect.poll`, as in `tests/features/debugging.spec.ts`.

### When to use it and when not to

- Await every Playwright action and web-first assertion.
- Make a helper `async` when it awaits anything; return `Promise<T>` in its type.
- Do not await inside a loop when the iterations do not depend on each other (next concept).

### Advantages and disadvantages

| Advantages                                       | Disadvantages                                             |
| ------------------------------------------------ | --------------------------------------------------------- |
| Async code reads top to bottom like normal code  | A forgotten await fails silently without a lint rule      |
| Errors arrive as normal `throw`, caught normally | `async` spreads: a caller of an async function awaits too |

### Common mistakes

1. A missing `await` on an assertion or action.
2. `forEach(async …)`: `forEach` does not wait, so the test ends before the work does.
3. Mixing `.then()` chains and `await` in one function.

### Best practices

- `for (const x of xs) await …` when order matters; `Promise.all` when it does not.
- Let the type say it: a helper that returns `Promise<void>` is a reminder to await it.

### Production recommendations

Keep the missing-await lint rule as an error, and the [TypeScript](../../glossary.md#typescript) `no-floating-promises` rule if your
setup has type-aware linting. Both catch whole classes of false passes.

### Told three ways

- **To a junior engineer:** Playwright calls take time; put `await` in front of each one.
- **To a senior engineer:** promises, not callbacks; await every action; never `forEach(async)`;
  lint for missing awaits.
- **In an interview:** "Every Playwright action and web-first assertion returns a promise and is
  awaited. Here eslint-plugin-playwright's missing-playwright-await is on, so a forgotten await fails
  lint. Fixed waits are banned; we await named conditions or poll."

### Questions

- **Interview:** Why can a test with a missing `await` pass?
  <details><summary>Answer</summary>The test finishes before the assertion's promise rejects.</details>
- **Coding:** Fix `items.forEach(async (i) => await addToCart(page, i))`.
  <details><summary>Answer</summary>`for (const i of items) await addToCart(page, i);`</details>
- **Scenario:** A spec is [flaky](../../glossary.md#flaky-test) because it uses `waitForTimeout(2000)` before a check. Replace it.
  <details><summary>Answer</summary>Await a web-first assertion, a `waitForResponse`, or `expect.poll`.</details>

## Concept: running work at the same time

### What it is

`Promise.all([a, b])` starts several promises together and waits for all of them; it rejects as soon as
one rejects. `Promise.allSettled` waits for all and reports each result, success or failure.
`Promise.race` settles with the first to finish.

### Why we need it

Independent work (reading two files, creating two pieces of test data, waiting for a response while
clicking) is faster in parallel. Waiting for a response that a click causes must also start before the
click, or the response can be missed.

### Simple explanation

```ts
// Independent: read both PDFs at the same time.
const [expected, actual] = await Promise.all([readPdf('expected.pdf'), readPdf('actual.pdf')]);

// Cause and effect: start waiting before the click, so the response cannot slip past.
const [response] = await Promise.all([
  page.waitForResponse('**/api/cart'),
  page.getByRole('button', { name: 'Add' }).click(),
]);

// Report every result, even failures, for example in a health check of several services.
const results = await Promise.allSettled(targets.map((t) => checkHealth(t)));
const down = results.filter((r) => r.status === 'rejected');
```

### Analogy

Making breakfast: put the kettle on and the toast in at the same time (`Promise.all`), rather than
waiting for the kettle before starting the toast.

### Diagram

```mermaid
flowchart LR
  S[Start] --> A[readPdf expected]
  S --> B[readPdf actual]
  A --> J{"Promise.all: both done?"}
  B --> J
  J -- yes --> C[Compare]
  J -- one rejected --> E[Throw that error]
```

### Real-world example

A test clicked "Save" and then called `waitForResponse`. On a fast server the response came back
between the two lines, and the test timed out waiting for a response that had already happened.
Starting the wait before the click fixed it.

### Enterprise and production example

[Fixtures](../../glossary.md#fixture) create independent test data in parallel to keep set-up short. Health checks and clean-up use
`allSettled`, because one failure should not hide the others.

### In this repository

- `packages/doc-compare/src/pdf.ts` and `word.ts` read the expected and actual documents together with
  `Promise.all`.
- `packages/rag-engine/src/rewrite.ts` runs several rewritten searches at once with
  `Promise.all(rewrites.map(…))`.
- AGENTS.md lists `waitForResponse` among the named conditions specs should wait for.

### When to use it and when not to

- `Promise.all` for independent work, and for "wait for the effect while doing the cause".
- `allSettled` when you need every result.
- Not for steps that depend on each other, or for many calls to a public demo site at once.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                              |
| --------------------------------------------- | ---------------------------------------------------------- |
| Faster set-up and checks                      | One failure rejects `Promise.all`; the others keep running |
| No missed responses when waiting starts first | Parallel calls can overload a small or shared service      |

### Common mistakes

1. `await` in a loop over independent work, making it slow.
2. Starting `waitForResponse` after the action that causes it.
3. Firing hundreds of requests at once at a site that is not yours.

### Best practices

- Start waits before the action, in the same `Promise.all`.
- Limit how many run at once when the list is long.

### Production recommendations

Measure: parallel set-up is worth it when it saves seconds per test across a large suite. Keep load
on shared services within what they are meant to take; load tests target only your own services.

### Told three ways

- **To a junior engineer:** do independent things at the same time with `Promise.all`.
- **To a senior engineer:** `all` for independent work and cause-and-effect waits, `allSettled` for
  reporting, bounded concurrency on long lists.
- **In an interview:** "I run independent work with Promise.all and start a waitForResponse in the same
  Promise.all as the click, so it can't be missed. The document comparison here reads expected and
  actual files together that way."

### Questions

- **Interview:** `Promise.all` versus `Promise.allSettled`?
  <details><summary>Answer</summary>`all` rejects at the first failure; `allSettled` waits and reports every result.</details>
- **Coding:** Wait for `**/api/order` while clicking "Place order".
  <details><summary>Answer</summary>`await Promise.all([page.waitForResponse('**/api/order'), placeOrder.click()]);`</details>
- **Scenario:** Set-up creates five independent users one by one and takes ten seconds. Improve it.
  <details><summary>Answer</summary>Create them with `Promise.all`, if the service allows it.</details>

## Concept: errors, error classes and causes

### What it is

An **error** stops normal flow: `throw new Error('message')`. `try`/`catch` handles it; `finally` runs
either way. An **error class** extends `Error`, so callers can tell kinds of failure apart with
`instanceof`. A **cause** (`new Error(message, { cause })`) keeps the original error inside a clearer one.

### Why we need it

A failing test should say what went wrong and what to do. "Request failed" wastes an hour;
"createBooking → 400: {"error":"checkin missing"}" points at the fix. Different failures also need
different handling: a demo site that is down should skip a test, not fail it.

### Simple explanation

```ts
class AppError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name; // "ConfigError", not "Error", in the report
  }
}
class ConfigError extends AppError {}

try {
  JSON.parse(text);
} catch (error: unknown) {
  // Wrap, don't swallow: keep the original as the cause.
  throw new ConfigError('settings.json is not valid JSON', { cause: error });
}

// Narrow before use: a catch can receive anything.
try {
  loadSettings();
} catch (error: unknown) {
  if (error instanceof ConfigError) console.error(error.message); // ours: print what to fix
  throw error; // either way, the run stops
}
```

### Analogy

An error class is the label on a returned parcel: "address unknown" and "damaged" need different
actions. The cause is the original delivery note, stapled to the back.

### Diagram

```mermaid
flowchart TB
  E[Error] --> A[AppError: our own failures]
  A --> C["ConfigError: invalid settings, before any browser"]
  A --> T["TargetDownError: a demo site did not answer"]
  C --> S1[Stop the run, print what to fix]
  T --> S2[Skip the spec, not fail it]
```

### Real-world example

A helper caught every error and returned `null`. A wrong password, a network failure and a server bug
all became "user is null" three steps later. Throwing a named error with the cause made each failure
obvious.

### Enterprise and production example

Teams have a small set of error classes, messages that name the operation and the fix, and a rule
against empty `catch` blocks. Expected conditions (a site down) are turned into skips or retries;
everything else fails loudly.

### In this repository

- `packages/shared/src/errors.ts`: `AppError` (sets `name` with `new.target.name`), `ConfigError`, and
  `TargetDownError`, which keeps the `target` it is about.
- `packages/shared/src/env.ts` throws `ConfigError` listing each invalid environment variable, before
  any browser starts.
- The fixtures in `packages/playwright-framework/src/fixtures/index.ts` skip a spec when its demo
  target fails the health check (`target-down: …`), so a site that is down is not a failure.
- AGENTS.md: errors follow "what, rule, consequence, fix", and an empty `catch {}` needs a comment.

### When to use it and when not to

- An error class when a caller handles that failure differently.
- `{ cause }` whenever you wrap an error.
- Not exceptions for normal outcomes a caller expects every time; return a value instead.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                                         |
| ------------------------------------------------- | ----------------------------------------------------- |
| Failures say what and why; callers handle by kind | Too many error classes are as unclear as none         |
| Causes keep the original stack for debugging      | A catch that rethrows the wrong thing hides the cause |

### Common mistakes

1. `catch {}` that hides the error.
2. `catch (e) { throw new Error('failed') }` without the cause.
3. Using `e.message` without checking `e instanceof Error`.

### Best practices

- Messages name the operation, the status and the first lines of the body.
- Catch only what you can handle; let the rest go up.

### Production recommendations

Log errors with their cause chain, redact tokens and personal data from messages. Keep the error
classes in a shared package so every part of the framework uses the same ones.

### Told three ways

- **To a junior engineer:** throw an error that says what went wrong and how to fix it.
- **To a senior engineer:** a small hierarchy, causes kept, `unknown` in catch narrowed with
  `instanceof`, expected conditions turned into skips.
- **In an interview:** "Our errors extend an AppError base that sets the name. ConfigError stops a run
  before any browser starts and lists the bad variables. A demo site failing its health check skips the
  spec instead of failing it. Wrapped errors keep the cause."

### Questions

- **Interview:** Why set `this.name = new.target.name`?
  <details><summary>Answer</summary>So reports show the subclass name, not just "Error".</details>
- **Coding:** Wrap a failed `JSON.parse` in a `ConfigError` that keeps the original.
  <details><summary>Answer</summary>`throw new ConfigError('bad JSON in settings.json', { cause: error });`</details>
- **Scenario:** A helper returns `null` on any error and tests fail later with confusing messages. Fix it.
  <details><summary>Answer</summary>Throw a named error with the operation and the cause; do not swallow it.</details>

## Exercises

1. Find a `forEach(async …)` in code you know and rewrite it.
2. Write `class BookingError extends AppError` with the booking id kept as a property.

## Hands-on lab

Set an invalid `HEAL_MODE` (for example `HEAL_MODE=sometimes`) and run one spec. Read the `ConfigError`
message and find where `env.ts` builds it.

## Mini project

Write `checkAll(targets)` that runs health checks with `Promise.allSettled` and returns the names of the
targets that are down, with a [unit test](../../glossary.md#unit-test) using fake checks.

## Quiz

1. What does `await` do? <details><summary>Answer</summary>Pauses the function until the promise settles.</details>
2. Why start `waitForResponse` before the click? <details><summary>Answer</summary>So a fast response is not missed.</details>
3. What type is the error in a `catch`? <details><summary>Answer</summary>`unknown`, so narrow it first.</details>

## Flashcards

| Front                | Back                                        |
| -------------------- | ------------------------------------------- |
| Promise              | A value that is not ready yet               |
| `Promise.all`        | Run together; reject at the first failure   |
| `Promise.allSettled` | Run together; report every result           |
| `{ cause }`          | Keep the original error inside a new one    |
| `new.target.name`    | The subclass's name, for the error's `name` |

## Summary

Await every Playwright action; lint catches the ones you forget. Run independent work with
`Promise.all`, and start waits before the action that causes them. Throw named errors that keep their
cause, and turn expected conditions, such as a site that is down, into skips.

## Revision

In a week, explain from memory why a missing `await` can make a test pass.

## See also

- Next in the course: TypeScript for [QA](../../glossary.md#qa) 4, modules, generics and utility types.
- [Debugging and reports in the Playwright course](../playwright/04-debugging-and-reports.md).
