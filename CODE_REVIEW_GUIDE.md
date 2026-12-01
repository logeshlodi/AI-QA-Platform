# Code review guide

How changes are reviewed here, by people and by assistants. The standards themselves are in
[CONTRIBUTING.md](CONTRIBUTING.md); this guide says how to apply them.

## What a review looks at

1. **The goal**: does the change do what it says, and only that? Unrelated changes go in their own commit.
2. **Tests**: new behaviour has a test at the lowest level that can prove it; the tests follow the
   spec standards (locators, waiting, assertions, structure, independence, targets, titles).
3. **Design**: code is in the right layer (spec, flow, page object, client, engine), not duplicated,
   and validated at its boundaries.
4. **Hygiene**: no focused tests, debug output, secrets, commented-out code or generated files without
   their source.
5. **Docs**: a new command, package or behaviour is in the README or docs; `docs/STATUS.md` is current.

## Severities

| Severity | Meaning                                     | What the author does                                      |
| -------- | ------------------------------------------- | --------------------------------------------------------- |
| must     | wrong, flaky, insecure or breaks a contract | fix before merging                                        |
| should   | breaks a standard                           | fix, or explain in the code with `// review-ok: <reason>` |
| consider | could read better                           | author's choice                                           |

## Writing a finding

Every finding, from a person or an assistant, has four parts so it can be acted on without a
conversation: **file:line — what breaks "rule": consequence. Fix.**

> `apps/web/tests/e2e/cart.spec.ts:42 — waitForTimeout(2000) breaks "Waiting": slow when the page is
fast and flaky when it is slow. Wait for the response: page.waitForResponse('**/api/cart').`

Review the lines that changed. Old problems nearby go in a separate note or issue, not in this review.

## Tools

- `pnpm review:uncommitted`: review before committing ([QUICKSTART_REVIEW.md](QUICKSTART_REVIEW.md));
  `pnpm review:staged` for only what is staged.
- `pnpm aiqa agents review --base origin/main`: the rule-based review of a branch; exit code 1 on a must.
- The `code-reviewer` agent and the `/review-code` prompt run the review skills and merge the results.
- CI runs lint, type-check, unit tests (including the seeded review eval), `pnpm ai-kit:check` and
  `pnpm knowledge:check`.

## Who reviews

[CODEOWNERS](CODEOWNERS) names the owner of each area. In this project there is one maintainer, so
the file mostly documents the areas; on a team, each area would list its reviewers.
