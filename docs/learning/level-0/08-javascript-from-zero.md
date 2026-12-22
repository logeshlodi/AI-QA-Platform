# JavaScript from zero

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [Computer and terminal basics](06-computer-and-terminal.md); [Node.js](../glossary.md#nodejs) installed
  (the [README](../glossary.md#readme)'s Quick start installs it)
- **Learning objectives:** by the end you can
  - write values, variables, arrays, objects and functions, and run them with Node.js;
  - explain why tests write `await`, and what happens without it;
  - read the first lines of a [Playwright](../glossary.md#playwright) test in this [repository](../glossary.md#repository).

## Concept: values, variables and functions

### What it is

**[JavaScript](../glossary.md#javascript)** is a programming language: a way to write instructions for a computer. **Node.js**
runs JavaScript outside a browser, which is how test tools run. A **value** is a piece of data
(`42`, `'standard_user'`, `true`); a **variable** is a name for a value; a **function** is a named,
reusable set of steps.

### Why we need it

Playwright, and most web test tools, are driven by JavaScript or [TypeScript](../glossary.md#typescript) (JavaScript with types,
next chapter). Every test you will read is made of these few pieces.

### Simple explanation

```js
// A variable holding text (a "string"), one holding a number, one holding true or false.
const user = 'standard_user';
const products = 6;
const loggedIn = true;

// An array: a list, numbered from 0.
const users = ['standard_user', 'locked_out_user'];
console.log(users[0]); // standard_user

// An object: named values together.
const product = { name: 'Sauce Labs Backpack', priceCents: 2999 };
console.log(product.name);

// A function: takes inputs (parameters), returns an output.
function price(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}
console.log(price(product.priceCents)); // $29.99

// An if: do something only when a condition is true.
if (products === 6) console.log('all products shown');
```

Save it as `hello.js` and run `node hello.js`. Use `const` for a name that will not change, and `let`
for one that will. `===` means "is exactly equal to".

### Analogy

Variables are labelled jars; values are what is in them. A function is a kitchen machine: put
ingredients in (parameters), press the button (call it), get the result out (return value).

### Diagram

```mermaid
flowchart LR
  V["const product = { priceCents: 2999 }"] --> C["price(product.priceCents)"]
  C --> F["function price(cents) …"]
  F --> R["returns '$29.99'"]
```

### Real-world example

A shop's website uses a function like `price` on every page, so prices are always shown the same
way; fix it once and every page is fixed.

### Enterprise and production example

Large codebases split functions into **modules** (files that `export` functions and `import` them
from other files), each with **[unit tests](../glossary.md#unit-test)** that call a function with inputs and check its output.

### In this repository

[`packages/playwright-framework/src/pages/saucedemo/login.page.ts`](../../../packages/playwright-framework/src/pages/saucedemo/login.page.ts)
has a function `login(username, password)` that fills two fields and clicks a button. The first line,
`import … from '@playwright/test'`, brings in Playwright; `export class LoginPage` lets tests use it.

### When to use it and when not to

- Write a function as soon as you repeat the same steps twice.
- Do not write one giant function that does everything; small functions are easier to test.

### Advantages and disadvantages

| Advantages                                                  | Disadvantages                                      |
| ----------------------------------------------------------- | -------------------------------------------------- |
| Runs everywhere: browsers, servers, [CI](../glossary.md#ci) | Very forgiving: many mistakes appear only when run |
| Huge number of libraries and examples                       | `==` and `===` differ, and other surprises         |

### Common mistakes

1. `=` (store a value) where you meant `===` (compare).
2. Arrays start at 0: the first item is `users[0]`.
3. Changing a `const`: the program stops with "Assignment to constant variable". Use `let` if it changes.

### Best practices

- Name things for what they are: `lockedOutUser`, not `u2`.
- Prefer `const`; use `let` only when the value must change.

### Production recommendations

Use a formatter (Prettier) and a linter (ESLint) so code looks the same and common mistakes are
caught before it runs; this repository runs both on every [commit](../glossary.md#commit).

### Told three ways

- **To a junior engineer:** values in variables, lists in arrays, named values in objects, steps in functions.
- **To a senior engineer:** small pure functions in modules, each unit tested, with lint and format
  enforced.
- **In an interview:** "JavaScript code is values, variables, arrays, objects and functions. In this
  repository the login [page object](../glossary.md#page-object) wraps the sign-in steps in one function, login(), which every test
  reuses."

### Questions

- **Interview:** `const` versus `let`?
  <details><summary>Answer</summary>A `const` name cannot be given a new value; a `let` can.</details>
- **Coding:** Write a function `isLockedOut(user)` that returns `true` for `'locked_out_user'`.
  <details><summary>Answer</summary>`function isLockedOut(user) { return user === 'locked_out_user'; }`</details>
- **Scenario:** `users[2]` prints `undefined`. Why?
  <details><summary>Answer</summary>The array has two items, numbered 0 and 1; there is no item 2.</details>

## Concept: promises, async and await

### What it is

Some steps take time: loading a page, waiting for a server. JavaScript does not stop and wait for
them; it gets a **[promise](../glossary.md#promise)**, a value that will arrive later. A function marked `async` can use
`await` to pause until a promise has its value.

### Why we need it

Every browser action in a test (open a page, click, read text) takes time. Without `await`, the test
moves on before the click has happened, and checks a page that has not changed yet.

### Simple explanation

```js
async function signIn(page) {
  await page.goto('https://www.saucedemo.com/'); // wait for the page to load
  await page.getByPlaceholder('Username').fill('standard_user');
  await page.getByRole('button', { name: 'Login' }).click(); // wait for the click
}
```

Each `await` means "finish this before the next line". Forgetting one is the most common beginner [bug](../glossary.md#bug)
in Playwright tests.

### Analogy

Ordering coffee: you get a receipt with a number (the promise) and wait for your number to be called
(`await`) before you drink. Drinking straight after paying, without waiting, gets you an empty cup.

### Diagram

```mermaid
sequenceDiagram
  participant Test
  participant Browser
  Test->>Browser: click Login (returns a promise)
  Note over Test: await: pause here
  Browser-->>Test: click done, page changed
  Test->>Browser: read the title
  Browser-->>Test: "Products"
```

### Real-world example

A weather app asks a server for today's forecast. It shows "loading…" until the promise resolves,
then shows the result; if it did not wait, it would show an empty card.

### Enterprise and production example

Servers handle thousands of requests at once because they do not block while waiting for a
database; each request `await`s its own query. A missing `await` there can lose an error silently.

### In this repository

Every action in [`saucedemo.smoke.spec.ts`](../../../packages/playwright-framework/tests/smoke/saucedemo.smoke.spec.ts)
is awaited, and each test is an `async` function. Lab 04 in
[`packages/examples/labs/04-missing-await`](../../../packages/examples/labs/04-missing-await) is a
test with one `await` missing, for you to find. The lint in [`eslint.config.mjs`](../../../eslint.config.mjs)
uses eslint-plugin-playwright, whose `missing-playwright-await` rule flags an [assertion](../glossary.md#assertion) that is not
awaited.

### When to use it and when not to

- `await` every Playwright action and every `expect` on a page or [locator](../glossary.md#locator).
- Do not `await` plain values such as `1 + 1`; it does nothing useful.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                                       |
| ---------------------------------------------------- | --------------------------------------------------- |
| Code reads top to bottom, like the steps it performs | A missing `await` fails only sometimes: hard to see |
| The program can do other work while it waits         | Errors inside an un-awaited promise can be lost     |

### Common mistakes

1. A missing `await` before `click()` or `expect(...)`: the test passes or fails at random.
2. Using `await` inside a function not marked `async`: the program refuses to run.
3. Waiting with a fixed pause ("sleep 2 seconds") instead of awaiting the real event.

### Best practices

- Let the linter catch un-awaited assertions (`playwright/missing-playwright-await`).
- Wait for something a user would see (`await expect(title).toHaveText('Products')`), never a timer.

### Production recommendations

Run the Playwright lint rules in CI, and consider typescript-eslint's `no-floating-promises` for
other code. A forgotten `await` that passes on a fast laptop is a [flaky test](../glossary.md#flaky-test) on a slow CI [runner](../glossary.md#runner).

### Told three ways

- **To a junior engineer:** browser steps take time; put `await` before each one.
- **To a senior engineer:** async correctness is a lint rule, not a review comment; most flakiness in
  new suites is a missing `await` or a fixed wait.
- **In an interview:** "Playwright actions return promises; I await every action and web-first
  assertion so steps run in order, and I let a lint rule catch un-awaited ones. Lab 04 here is
  exactly that bug."

### Questions

- **Interview:** What is a promise?
  <details><summary>Answer</summary>A value that will arrive later, such as the result of a click
  or a page load.</details>
- **Coding:** Fix `async function t(page) { page.goto(url); await expect(page).toHaveTitle('Swag Labs'); }`.
  <details><summary>Answer</summary>Put `await` before `page.goto(url)`.</details>
- **Scenario:** A test passes locally and fails in CI one time in ten. What do you check first?
  <details><summary>Answer</summary>A missing `await` or a fixed wait.</details>

## Exercises

1. Write an object for a user (`name`, `password`, `lockedOut`) and a function that prints a
   sentence about it.
2. Write an array of three prices in cents and print the total, using a loop or `reduce`.

## Hands-on lab

Do [Lab 04, missing await](../../../packages/examples/labs/04-missing-await) without opening its
solution: run it, read the failure, find the missing `await`.

## Mini project

Write `cart.js`: an array of products (name and price in cents), a function that adds one, and a
function that returns the total as `$12.34`. Run it with `node cart.js`.

## Quiz

1. What runs JavaScript outside a browser? <details><summary>Answer</summary>Node.js.</details>
2. What does `await` do? <details><summary>Answer</summary>Pauses until a promise has its value.</details>
3. First item of an array? <details><summary>Answer</summary>Index 0.</details>

## Flashcards

| Front    | Back                                            |
| -------- | ----------------------------------------------- |
| `const`  | A name whose value does not change              |
| Function | Named, reusable steps with inputs and an output |
| Promise  | A value that arrives later                      |
| `await`  | Wait for the promise before going on            |

## Summary

JavaScript is values, variables, arrays, objects and functions. Slow steps return promises; `await`
each one so a test runs in order. A missing `await` is the classic flaky-test bug.

## Revision

In a week, write a small `async` function from memory that opens a page and checks its title.

## See also

- [TypeScript from zero](09-typescript-from-zero.md), next.
- [Playwright features](../02-playwright-features.md).
