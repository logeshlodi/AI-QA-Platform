# Your first test in 15 minutes

From nothing to a green Playwright test that you wrote yourself. You need a computer with Windows,
macOS or Linux, an internet connection, and the README's Quick start done (Node.js, pnpm and Git
installed; the repository cloned). If any word here is new, [Level 0](level-0/README.md) explains it.
No installing at all: open the repository in a Codespace
([installation, step 0](../setup/installation.md#0-or-install-nothing-open-it-in-a-dev-container)) and
start at step 3.

| Minutes | Step                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------ |
| 0–2     | [1. Open the repository in a terminal](#1-open-the-repository-in-a-terminal-2-minutes)                 |
| 2–6     | [2. Install the browsers](#2-install-the-browsers-4-minutes)                                           |
| 6–8     | [3. Run the unfinished test and watch it fail](#3-run-the-unfinished-test-and-watch-it-fail-2-minutes) |
| 8–12    | [4. Sign in](#4-sign-in-4-minutes)                                                                     |
| 12–14   | [5. Check what the user sees](#5-check-what-the-user-sees-2-minutes)                                   |
| 14–15   | [6. Break it on purpose](#6-break-it-on-purpose-1-minute)                                              |

The test signs in to [SauceDemo](https://www.saucedemo.com), a public shop made for practising, and
checks that the products page opens.

## 1. Open the repository in a terminal (2 minutes)

```bash
cd AI-QA-Platform
npx pnpm install
```

`cd` moves into the folder you cloned; `npx pnpm install` downloads the libraries the project uses. It
is fast if you already ran it in the Quick start. (`npx pnpm` runs the project's own copy of pnpm; if
pnpm is installed on your computer, plain `pnpm` works too, as in the rest of the guides.)

## 2. Install the browsers (4 minutes)

```bash
npx pnpm --filter @aiqa/examples exec playwright install chromium
```

Playwright drives a real browser. This downloads the one it is tested with (Chromium, the open-source
base of Chrome), once.

## 3. Run the unfinished test and watch it fail (2 minutes)

```bash
npx pnpm lab 00
```

This runs [`packages/examples/labs/00-first-test/exercise.spec.ts`](../../packages/examples/labs/00-first-test/exercise.spec.ts).
It fails after five seconds with a message like:

```text
Error: expect(locator).toHaveText(expected) failed
Locator: getByTestId('title')
Expected: "TODO"
Error: element(s) not found
```

That is the test doing its job: it expected a page title and found none, because nobody has signed in.
Open the file in your editor (VS Code: `code packages/examples/labs/00-first-test/exercise.spec.ts`).

## 4. Sign in (4 minutes)

Replace the comment `// Step 4 …` with these three lines:

```ts
await page.getByPlaceholder('Username').fill('standard_user');
await page.getByPlaceholder('Password').fill('secret_sauce');
await page.getByRole('button', { name: 'Login' }).click();
```

What each part does:

| Code                                     | Meaning                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------- |
| `page`                                   | The browser tab Playwright opened for this test.                                |
| `getByPlaceholder('Username')`           | Find the field whose grey hint text says "Username", the way a user would.      |
| `.fill('standard_user')`                 | Type into it. `standard_user` and `secret_sauce` are printed on the login page. |
| `getByRole('button', { name: 'Login' })` | Find the button a screen reader would call "Login".                             |
| `.click()`                               | Click it.                                                                       |
| `await`                                  | Wait for this step to finish before the next. Every step needs one.             |

## 5. Check what the user sees (2 minutes)

Replace `'TODO'` with `'Products'`, and add a check on the address just above it:

```ts
await expect(page).toHaveURL(/inventory\.html/);
await expect(page.getByTestId('title')).toHaveText('Products', { timeout: 5_000 });
```

| Code                                        | Meaning                                                                          |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| `expect(page).toHaveURL(/inventory\.html/)` | The address now contains `inventory.html`: the products page opened.             |
| `getByTestId('title')`                      | The element SauceDemo marks `data-test="title"` (set in the lab config).         |
| `toHaveText('Products')`                    | Its text must be exactly `Products`. It keeps checking until it is, or 5 s pass. |

Run it again:

```bash
npx pnpm lab 00
```

```text
  ✓  1 [exercise] › labs/00-first-test/exercise.spec.ts › a standard user signs in and sees the products
  1 passed
```

Green. You wrote a test. Your file should now look much like
[`solution.spec.ts`](../../packages/examples/labs/00-first-test/solution.spec.ts) (`pnpm lab 00 --solution`
runs it).

## 6. Break it on purpose (1 minute)

Change `'standard_user'` to `'locked_out_user'` and run `pnpm lab 00` again. It fails: that user is
not allowed in, so the products page never opens. Read the message, then put `standard_user` back.

A test you have seen fail for the right reason is a test you can trust.

## What next

- See what happened step by step: `pnpm --filter @aiqa/examples exec playwright test labs/00-first-test --project=exercise --trace on`,
  then `pnpm --filter @aiqa/examples exec playwright show-report` and open the trace.
- Write the same test with a page object: [Framework design](03-framework-design.md).
- Do lab 01 next: `pnpm lab 01`. The [labs README](../../packages/examples/README.md) lists all of them.
- Then follow the [learning path](README.md) from stop 1.

## If it does not work

| You see                                    | Do this                                                                                                                                                                      |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Cannot find module '…\pnpm\bin\pnpm.cjs'` | The folder path has a space in it (`Playwright Workplace`). Clone to a folder without spaces, or install pnpm (`npm install -g pnpm`) and type `pnpm` instead of `npx pnpm`. |
| `Executable doesn't exist`                 | Step 2 was skipped: `pnpm exec playwright install chromium`.                                                                                                                 |
| `getaddrinfo ENOTFOUND www.saucedemo.com`  | No internet, or a proxy blocks the site. Open it in your browser first.                                                                                                      |
| `'await' expressions are only allowed …`   | A line is outside the `async ({ page }) => { … }` block. Move it in.                                                                                                         |
| A timeout on `fill`                        | A typo in `'Username'` or `'Password'`: the hint text must match exactly.                                                                                                    |

[Troubleshooting](../troubleshooting.md) has more.
