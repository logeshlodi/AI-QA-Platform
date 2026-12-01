<!-- Generated from ai-kit/instructions/general.md by pnpm ai-kit:sync. Edit the source, not this file. -->

# AI-QA-Platform: instructions for coding assistants

A Playwright + TypeScript monorepo (pnpm workspaces) for UI, API, data, mobile, contract, load and
AI-assisted testing, with its own demo services (`apps/order-service`, `apps/web`). It is also a
learning project: code is read by beginners, so it must be plain and explained.

## How to work here

- Read before writing: find the nearest existing example of what you are adding and follow it.
  `CONTRIBUTING.md` (coding standards, how to extend) and `docs/architecture.md` are the references.
- Make the smallest change that does the job. Do not reformat, rename or "tidy" code you were not asked
  to touch.
- After a change, run the narrowest check that proves it: `pnpm test:unit -- <path>`, `pnpm lint`,
  `pnpm typecheck`, or the one spec you changed (`pnpm --filter <pkg> exec playwright test <file>`).
- Say what you ran and what it printed. Never claim a test passes without running it.
- The person commits and pushes. Do not run `git push`, do not rewrite history, do not use `--no-verify`.

## Mandatory

- TypeScript strict mode; zod at every boundary where data comes from outside (env, files, HTTP, model output).
- Specs import `test` and `expect` from the package's `src/fixtures`, never from `@playwright/test`.
- Locators live in page objects, screen objects or components, with `.describe()`; specs call them.
- Every test asserts something a user would see, and runs alone, in any order, in parallel.
- Secrets come from environment variables; `.env.example` lists them with fake values.
- Comments explain why, in full sentences; names say what.

## Forbidden

- `waitForTimeout`, `sleep`, `setTimeout` in tests; `if (await x.isVisible())` branches.
- XPath in a suite; `force: true` without a comment saying why.
- `test.describe.serial` / `mode: 'serial'` (use a test lock for a shared resource).
- Load or security tests against any site but our own order service and web app.
- Real tokens, passwords or personal data in code, fixtures, logs or examples.
- Adding a dependency without saying why and checking its licence (`pnpm security:licences`).

## When something breaks a rule

Error messages, review findings and lint messages follow one template so they can be acted on without
asking: **what** (the identifier or file:line), **rule** (which one), **consequence** (what goes wrong
if it stays), **fix** (the change to make). Example:
`apps/web/tests/e2e/cart.spec.ts:42 — waitForTimeout(2000) breaks "Waiting": the test is slow when the
page is fast and flaky when it is slow. Wait for the response: page.waitForResponse('**/api/cart').`
