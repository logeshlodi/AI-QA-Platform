---
applyTo: "**/*.{ts,tsx,mjs,js}"
description: General TypeScript and JavaScript style for the whole repository
---
<!-- Generated from ai-kit/instructions/code-style.instructions.md by pnpm ai-kit:sync. Edit the source, not this file. -->

# Code style

## Mandatory

- Prettier formats, ESLint lints (`pnpm format`, `pnpm lint`); the commit hook runs both.
- Strict TypeScript; prefer `unknown` plus a zod parse over `any`; exported functions have explicit
  return types when they are part of a package's API.
- Small pure functions with a unit test in the package's `tests/` (Vitest) for any logic with branches.
- Comments say why, in sentences; a file starts with a comment saying what it is for.
- Node scripts are ES modules (`.mjs`) and run on the Node version in `engines`.

## Forbidden

- `any` without a comment saying why; `// @ts-ignore` (use `@ts-expect-error` with a reason).
- `console.log` left in library code (use the package logger); empty `catch {}` without a comment.
- New dependencies for what a few lines can do; default exports in packages.

## Error-message template

`<identifier> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`
