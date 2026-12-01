---
name: dependency-upgrade
description: 'Upgrade a dependency safely in the pnpm catalog: read the changelog, find breaking changes that touch this repo, update, run the affected checks, and write the migration note.'
---

# Dependency upgrade

Upgrade one thing at a time and prove nothing else moved.

## Steps

1. Read the release notes between the current and target version; list breaking changes and deprecations.
2. Search the repo for each affected API; list the files that use it.
3. Change the version in `pnpm-workspace.yaml` (catalog) — not in individual package.json files.
4. `npx pnpm install`; check the lockfile diff touches only this package and its tree.
5. Fix usages; run `pnpm typecheck`, `pnpm lint`, the affected suites (`incremental-execution`),
   `pnpm security:licences` and `pnpm security:audit`. For Playwright also `pnpm browsers` and the
   visual baselines.
6. Write the note: versions, breaking changes that applied, files changed, checks and results.
