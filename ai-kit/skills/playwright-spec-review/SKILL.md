---
name: playwright-spec-review
description: 'Review the changed lines of Playwright specs and page objects against the repository standards: locators, waiting, assertions, structure, independence, targets, titles.'
---

# Playwright spec review (changed lines only)

Review Playwright specs and page objects the way this repository's review does, on the lines that changed.

## Steps

1. Get the changed lines. For uncommitted work run `pnpm review:uncommitted`; for a branch run
   `pnpm aiqa agents review --base <ref> --no-model --markdown review.md`. The command applies the
   mechanical rules; read its output first, it is the floor, not the ceiling.
2. Read `references/rules.md`. For each changed line in a spec or page object, check the sections in
   order: Locators, Waiting, Assertions, Structure, Independence, Targets, Titles.
3. Add judgement findings the rules cannot see: a test checking two behaviours, an assertion that
   cannot fail, a title that lies about what is checked, data shared between tests.
4. Write each finding with the error template: `file:line — what breaks "rule": consequence. fix.`
5. Output JSON matching `assets/REPORT_SCHEMA.json`, then the markdown table.

## Severity

- **must**: the test is wrong, flaky or leaks a secret. Fix before merging.
- **should**: breaks a standard; fix unless there is a written reason.
- **consider**: readability; the author decides.

## Files in this skill

- `skill-card.yaml`: inputs, outputs, quality rules and scenarios.
- `assets/REPORT_SCHEMA.json`
- `references/rules.md`
- `examples/`: worked examples.
- `evals/seeded.spec.ts.txt` and `evals/expected.json`: the seeded eval (planted issues and the findings that must be reported).
